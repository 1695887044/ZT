using Microsoft.Data.Sqlite;
using static Rgv.Offline.Package;

namespace Rgv.Offline;

// v1 仅补充历史库可空字段，与采集服务 FrameRepository 的旧库迁移保持一致。
// 先逐库只读检查。可重入的加列不破坏旧程序，失败时保留已提交的列及原始快照。
internal static class Migration
{
    private static SqliteConnection Open(string file,SqliteOpenMode mode)
    {
        var db = new SqliteConnection(new SqliteConnectionStringBuilder {
            DataSource=file, Mode=mode, Pooling=false, DefaultTimeout=5
        }.ToString());
        try { db.Open(); return db; } catch { db.Dispose(); throw; }
    }
    internal static void CheckAndUpgrade(string root,Action<string> report)
    {
        var data = Path.Combine(root,"data");
        var projects = Path.Combine(data,"projects");
        var files = new List<string> { Path.Combine(data,"twin.db"), Path.Combine(data,"frames.db") };
        if (Directory.Exists(projects)) files.AddRange(Directory.EnumerateDirectories(projects).Select(dir=>Path.Combine(dir,"data","frames.db")));
        var pending = new List<string>();
        foreach (var file in files.Where(File.Exists))
        {
            using var db = Open(file,SqliteOpenMode.ReadOnly);
            using var cmd = db.CreateCommand();
            cmd.CommandText = "PRAGMA quick_check(1)";
            Require(cmd.ExecuteScalar() as string == "ok","数据库检查失败，"+file);
            cmd.CommandText = "PRAGMA user_version";
            Require(Convert.ToInt32(cmd.ExecuteScalar()) is 0 or 1,"数据库结构版本未支持，"+file);
            if (Path.GetFileName(file) == "twin.db")
            {
                cmd.CommandText = "SELECT projects.name,designs.project,versions.document FROM projects,designs,versions LIMIT 0";
                cmd.ExecuteNonQuery();
            }
            else
            {
                cmd.CommandText = "SELECT device_key,ts,fields_json FROM frames LIMIT 0";
                cmd.ExecuteNonQuery();
                cmd.CommandText = "SELECT COUNT(*) FROM pragma_table_info('frames') WHERE name='protocol_id'";
                if (Convert.ToInt32(cmd.ExecuteScalar()) == 0) pending.Add(file);
            }
        }
        foreach (var file in pending)
        {
            report("补充历史协议字段，"+Path.GetRelativePath(root,file));
            using var db = Open(file,SqliteOpenMode.ReadWrite);
            using var transaction = db.BeginTransaction();
            using var cmd = db.CreateCommand();
            cmd.Transaction = transaction;
            cmd.CommandText = "ALTER TABLE frames ADD COLUMN protocol_id TEXT";
            cmd.ExecuteNonQuery();
            transaction.Commit();
        }
    }
}
