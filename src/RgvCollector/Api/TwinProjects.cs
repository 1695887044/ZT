using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Data.Sqlite;

namespace RgvCollector.Api;

/// <summary>独立于报文历史。每次保存追加一份设计版本，项目目录只查询摘要。</summary>
public static class TwinProjects
{
    public record ProjectInput(string? Name, string? Code, string? Customer, string? Site, string? Note,
        long Revision, DesignInput[]? Designs);
    public record PropertyUpdate(string Id, long Revision);
    public record DesignInput(string? Name, long Revision, JsonElement Document,
        long? ProjectRevision = null, PropertyUpdate[]? PropertyUpdates = null);
    private record SavedDesign(string Id, string Name, string ProjectId, long Revision);
    private sealed class InvalidDesign(string message) : Exception(message);
    private sealed class Conflict : Exception;
    private sealed class Missing : Exception;

    public static void MapTwinProjects(this WebApplication app, AppPaths paths)
    {
        var connection = new SqliteConnectionStringBuilder {
            DataSource = Path.Combine(paths.DataDir, "twin.db"), ForeignKeys = true
        }.ToString();
        var ready = false;
        var gate = new object();
        IResult Run(Func<Session, object> action, bool write = false)
        {
            try
            {
                using var db = new SqliteConnection(connection);
                db.Open();
                lock (gate)
                {
                    if (!ready)
                    {
                        using var create = db.CreateCommand();
                        create.CommandText = Schema;
                        create.ExecuteNonQuery();
                        ready = true;
                    }
                }
                using var transaction = db.BeginTransaction(deferred: !write);
                var result = action(new Session(db, transaction));
                transaction.Commit();
                return Results.Ok(result);
            }
            catch (Missing) { return Results.NotFound(new { error = "项目、方案或版本不存在，请刷新项目列表。" }); }
            catch (Conflict) { return Results.Conflict(new { error = "其他窗口已修改或删除此记录。请先导出或另存当前设计，再重新打开最新版本。" }); }
            catch (InvalidDesign e) { return Results.BadRequest(new { error = e.Message }); }
            catch (SqliteException e) when (e.SqliteExtendedErrorCode == 2067)
            { return Results.Conflict(new { error = "项目名称或项目内方案名称重复，请更换名称。" }); }
            catch (SqliteException e)
            {
                app.Logger.LogError(e, "读写数字孪生项目失败");
                return Results.Json(new { error = "项目数据库暂不可用，请稍后重试。" }, statusCode: 503);
            }
        }
        var api = app.MapGroup("/api/twin");
        api.AddEndpointFilter(async (context, next) => {
            context.HttpContext.Response.Headers.CacheControl = "no-store";
            return await next(context);
        });
        api.MapGet("/projects", () => Run(s => s.Projects()));
        api.MapGet("/projects/{id}", (string id) => Run(s => s.Projects(id).SingleOrDefault() ?? throw new Missing()));
        api.MapPost("/projects", (ProjectInput input) => Run(s => s.SaveProject(null, input), true));
        api.MapPut("/projects/{id}", (string id, ProjectInput input) => Run(s => s.SaveProject(id, input), true));
        var collection = app.Services.GetRequiredService<ProjectCollection>();
        api.MapDelete("/projects/{id}", (string id, long revision) => id == collection.Active.Project.Id
            ? Results.Conflict(new { error = "该项目正在用于采集。请先切换到其他项目。" })
            : Run(s => s.DeleteProject(id, revision), true));
        api.MapPost("/projects/{id}/designs", (string id, DesignInput input) => Run(s => s.SaveDesign(id, null, input), true));
        api.MapGet("/designs/{id}", (string id, long? version) => Run(s => s.Design(id, version)));
        api.MapGet("/designs/{id}/versions", (string id) => Run(s => s.Versions(id)));
        api.MapPut("/designs/{id}", (string id, DesignInput input) => Run(s => s.SaveDesign(null, id, input), true));
        api.MapDelete("/designs/{id}", (string id, long revision) => Run(s => s.DeleteDesign(id, revision), true));
    }

    private const string Schema = """
        CREATE TABLE IF NOT EXISTS projects (
          id TEXT PRIMARY KEY, name TEXT COLLATE NOCASE UNIQUE NOT NULL, code TEXT NOT NULL,
          customer TEXT NOT NULL, site TEXT NOT NULL, note TEXT NOT NULL, revision INTEGER NOT NULL, updated INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS designs (
          id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          name TEXT COLLATE NOCASE NOT NULL, revision INTEGER NOT NULL, UNIQUE(project,name)
        );
        CREATE TABLE IF NOT EXISTS versions (
          design TEXT NOT NULL REFERENCES designs(id) ON DELETE CASCADE, revision INTEGER NOT NULL,
          updated INTEGER NOT NULL, lines INTEGER NOT NULL, modules INTEGER NOT NULL, document TEXT NOT NULL,
          PRIMARY KEY(design,revision)
        );
        """;

    private sealed class Session(SqliteConnection db, SqliteTransaction transaction)
    {
        private readonly long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        private SqliteCommand Command(string sql, params object[] args)
        {
            var cmd = db.CreateCommand();
            cmd.Transaction = transaction;
            cmd.CommandText = sql;
            for (var i = 0; i < args.Length; i++) cmd.Parameters.AddWithValue("@p" + i, args[i]);
            return cmd;
        }
        private void Change(string sql, params object[] args)
        {
            using var cmd = Command(sql, args);
            if (cmd.ExecuteNonQuery() != 1) throw new Conflict();
        }
        private List<T> Rows<T>(string sql, Func<SqliteDataReader, T> read, params object[] args)
        {
            using var cmd = Command(sql, args);
            using var reader = cmd.ExecuteReader();
            var rows = new List<T>();
            while (reader.Read()) rows.Add(read(reader));
            return rows;
        }
        private static string Field(string? raw, int limit = 80, bool required = false)
        {
            var text = raw?.Trim() ?? "";
            if (required && text.Length == 0) throw new InvalidDesign("请输入名称。");
            if (text.Length > limit) throw new InvalidDesign($"字段长度不能超过 {limit} 个字符。");
            return text;
        }
        public List<object> Projects(string? id = null)
        {
            var withDocs = id != null;
            var designs = Rows($"""
                SELECT d.project,d.id,d.name,d.revision,v.updated,v.lines,v.modules{(withDocs ? ",v.document" : "")}
                FROM designs d JOIN versions v ON d.id=v.design AND d.revision=v.revision
                WHERE @p0='' OR d.project=@p0 ORDER BY v.updated DESC,d.name
                """, r => new {
                    projectId = r.GetString(0), id = r.GetString(1), name = r.GetString(2), revision = r.GetInt64(3),
                    updated = r.GetInt64(4), lines = r.GetInt32(5), modules = r.GetInt32(6),
                    document = withDocs ? JsonSerializer.Deserialize<JsonElement>(r.GetString(7)) : (JsonElement?)null
                }, id ?? "").ToLookup(d => d.projectId);
            return Rows<object>("SELECT id,name,code,customer,site,note,revision,updated FROM projects WHERE @p0='' OR id=@p0 ORDER BY updated DESC,name",
                r => new { id = r.GetString(0), name = r.GetString(1), code = r.GetString(2), customer = r.GetString(3),
                    site = r.GetString(4), note = r.GetString(5), revision = r.GetInt64(6), updated = r.GetInt64(7),
                    propertySync = true, designs = designs[r.GetString(0)].ToArray() }, id ?? "");
        }
        public object SaveProject(string? id, ProjectInput input)
        {
            var create = id == null;
            id ??= Guid.NewGuid().ToString("N");
            var name = Field(input.Name, required: true);
            string code = Field(input.Code), customer = Field(input.Customer), site = Field(input.Site), note = Field(input.Note, 1000);
            SavedDesign? firstDesign = null;
            if (create)
            {
                Change("INSERT INTO projects VALUES(@p0,@p1,@p2,@p3,@p4,@p5,1,@p6)", id,name,code,customer,site,note,now);
                foreach (var design in input.Designs ?? [])
                {
                    var saved = SaveDesign(id, null, design);
                    firstDesign ??= saved;
                }
            }
            else Change("""
                UPDATE projects SET name=@p1,code=@p2,customer=@p3,site=@p4,note=@p5,updated=@p6,revision=revision+1
                WHERE id=@p0 AND revision=@p7
                """, id,name,code,customer,site,note,now,input.Revision);
            return new { id, name, firstDesign };
        }
        public object DeleteProject(string id, long revision)
        {
            Change("DELETE FROM projects WHERE id=@p0 AND revision=@p1", id, revision);
            return new { id };
        }
        public object Design(string id, long? version) => Rows<object>("""
            SELECT d.id,d.name,d.revision,p.id,p.name,v.revision,v.document
            FROM designs d JOIN projects p ON p.id=d.project JOIN versions v ON d.id=v.design
            WHERE d.id=@p0 AND v.revision=coalesce(@p1,d.revision)
            """, r => new { id=r.GetString(0), name=r.GetString(1), revision=r.GetInt64(2), projectId=r.GetString(3),
                projectName=r.GetString(4), version=r.GetInt64(5), document=JsonSerializer.Deserialize<JsonElement>(r.GetString(6)) },
                id, (object?)version ?? DBNull.Value).SingleOrDefault() ?? throw new Missing();
        public object Versions(string id) => Rows("""
            SELECT revision,updated,lines,modules FROM versions WHERE design=@p0 ORDER BY revision DESC
            """, r => new { revision=r.GetInt64(0), updated=r.GetInt64(1), lines=r.GetInt32(2), modules=r.GetInt32(3) }, id);
        private string Parent(string id) => Rows("SELECT project FROM designs WHERE id=@p0", r => r.GetString(0), id)
            .SingleOrDefault() ?? throw new Missing();
        private void Touch(string project) => Change("UPDATE projects SET revision=revision+1,updated=@p0 WHERE id=@p1", now,project);
        private static JsonElement SyncModels(string saved, JsonElement document)
        {
            var sibling = JsonNode.Parse(saved)!.AsObject();
            var motion = sibling["motion"] ??= new JsonObject { ["delay"] = 0, ["bindings"] = new JsonObject() };
            if (motion is not JsonObject) throw new InvalidDesign("关联方案运行属性无效。");
            var definitions = motion["properties"] ??= new JsonObject { ["version"] = 1, ["instances"] = new JsonArray() };
            if (definitions is not JsonObject data || data["instances"] is not JsonArray instances)
                throw new InvalidDesign("关联方案实例属性无效。");
            JsonArray models = new();
            if (document.TryGetProperty("motion", out var source) && source.ValueKind == JsonValueKind.Object &&
                source.TryGetProperty("properties", out var props))
            {
                if (props.ValueKind != JsonValueKind.Object || !props.TryGetProperty("models", out var rows) ||
                    rows.ValueKind != JsonValueKind.Array) throw new InvalidDesign("项目属性定义无效。");
                models = JsonNode.Parse(rows.GetRawText())!.AsArray();
            }
            data["models"] = models;
            if (models.Count == 0 && instances.Count == 0) motion.AsObject().Remove("properties");
            return JsonSerializer.SerializeToElement(sibling);
        }
        public SavedDesign SaveDesign(string? parent, string? id, DesignInput? input)
        {
            if (input == null) throw new InvalidDesign("缺少方案。");
            var name = Field(input.Name, required: true);
            var doc = input.Document;
            if (doc.ValueKind != JsonValueKind.Object || !doc.TryGetProperty("map", out var map) || map.ValueKind != JsonValueKind.Object ||
                !map.TryGetProperty("version", out var format) || format.ValueKind != JsonValueKind.Number || !format.TryGetInt32(out var v) || v != 2 ||
                !map.TryGetProperty("lines", out var lines) || lines.ValueKind != JsonValueKind.Array || lines.GetArrayLength() == 0 ||
                !map.TryGetProperty("modules", out var modules) || modules.ValueKind != JsonValueKind.Array ||
                !doc.TryGetProperty("payloads", out var payloads) || payloads.ValueKind != JsonValueKind.Object ||
                !doc.TryGetProperty("speed", out var speed) || speed.ValueKind != JsonValueKind.Number || !speed.TryGetDouble(out var value) || value is < 1 or > 10000)
                throw new InvalidDesign("方案需要有效的线路、地图、负载配置与仿真速度。");
            var project = parent ?? Parent(id!);
            // 只同步型号定义，兄弟方案的几何、实例字段和点位均从自身旧版本读取。
            if (input.ProjectRevision is long expected)
            {
                var actual = Rows("SELECT revision FROM projects WHERE id=@p0", r => r.GetInt64(0), project).SingleOrDefault();
                if (actual != expected) throw new Conflict();
                foreach (var update in input.PropertyUpdates ?? [])
                {
                    if (update.Id == id || Parent(update.Id) != project)
                        throw new InvalidDesign("同型号属性同步对象无效。");
                    var row = Rows("""
                        SELECT d.name,v.document FROM designs d JOIN versions v ON d.id=v.design AND d.revision=v.revision
                        WHERE d.id=@p0 AND d.revision=@p1
                        """, r => new { Name=r.GetString(0), Document=r.GetString(1) }, update.Id, update.Revision)
                        .SingleOrDefault() ?? throw new Conflict();
                    SaveDesign(null, update.Id, new DesignInput(row.Name, update.Revision, SyncModels(row.Document, doc)));
                }
            }
            Touch(project);
            long revision = 1;
            if (id == null)
            {
                id = Guid.NewGuid().ToString("N");
                Change("INSERT INTO designs VALUES(@p0,@p1,@p2,1)", id,project,name);
            }
            else
            {
                Change("UPDATE designs SET name=@p0,revision=revision+1 WHERE id=@p1 AND revision=@p2", name,id,input.Revision);
                revision = input.Revision + 1;
            }
            Change("INSERT INTO versions VALUES(@p0,@p1,@p2,@p3,@p4,@p5)", id,revision,now,lines.GetArrayLength(),modules.GetArrayLength(),doc.GetRawText());
            return new SavedDesign(id, name, project, revision);
        }
        public object DeleteDesign(string id, long revision)
        {
            Touch(Parent(id));
            Change("DELETE FROM designs WHERE id=@p0 AND revision=@p1", id,revision);
            return new { id };
        }
    }
}
