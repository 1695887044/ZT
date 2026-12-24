import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')

test('停机文件锁重试窗口：瞬时占用等待释放，持续占用有界超时', { timeout: 120000 }, t => {
  const base = join(repo, '.build-tmp')
  mkdirSync(base, { recursive: true })
  const work = mkdtempSync(join(base, 'stop-lock-test-'))
  assert.equal(dirname(work), base)
  t.after(() => rmSync(work, { recursive: true, force: true }))

  const cs = s => s.replaceAll('\\', '/')
  writeFileSync(join(work, 'LockProbe.csproj'), `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType><TargetFramework>net9.0-windows</TargetFramework>
    <ImplicitUsings>enable</ImplicitUsings><Nullable>enable</Nullable>
  </PropertyGroup>
  <ItemGroup>
    <Compile Include="${cs(join(repo, 'src/RgvUpdater/Collector.cs'))}" Link="Collector.cs" />
    <Compile Include="${cs(join(repo, 'src/RgvUpdater/Package.cs'))}" Link="Package.cs" />
  </ItemGroup>
  <ItemGroup>
    <PackageReference Include="System.ServiceProcess.ServiceController" Version="9.0.0" />
  </ItemGroup>
</Project>`)

  writeFileSync(join(work, 'Program.cs'), `using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using Rgv.Offline;

namespace LockProbe;

internal static class Program
{
    private static int FreePort()
    {
        var l = new TcpListener(IPAddress.Loopback, 0);
        l.Start(); int p = ((IPEndPoint)l.LocalEndpoint).Port; l.Stop(); return p;
    }
    private static void Require(bool ok, string message)
    {
        if (!ok) throw new Exception(message);
        Console.WriteLine("PASS " + message);
    }
    public static int Main(string[] args)
    {
        var dir = Path.Combine(args[0], "fixture");
        Directory.CreateDirectory(Path.Combine(dir, "config"));
        var exe = Path.Combine(dir, "RgvCollector.exe");
        File.WriteAllBytes(exe, new byte[] { 1, 2, 3, 4 });
        File.WriteAllText(Path.Combine(dir, "config/service.json"),
            "{\\"serviceName\\":\\"RgvStopLockUnitTest\\",\\"web\\":{\\"port\\":" + FreePort() + ",\\"listenAddress\\":\\"127.0.0.1\\",\\"allowLan\\":false},\\"tcp\\":{\\"port\\":" + FreePort() + ",\\"listenAddress\\":\\"127.0.0.1\\"}}");
        using var host = new Collector(dir);

        // 1. 外部句柄持续占用 850ms 后释放：Stop 的有界重试必须等待释放并成功。
        var held = File.Open(exe, FileMode.Open, FileAccess.ReadWrite, FileShare.None);
        var releaser = new Thread(() => { Thread.Sleep(850); held.Dispose(); }) { IsBackground = true };
        releaser.Start();
        var sw = Stopwatch.StartNew();
        host.Stop();
        sw.Stop();
        releaser.Join();
        Require(sw.Elapsed.TotalMilliseconds >= 750 && sw.Elapsed.TotalSeconds < 4, $"Stop retries file lock until release ({sw.ElapsedMilliseconds}ms)");

        // 2. 直接验证 EnsureStopped 超时有界并给出明确占用错误。
        var lock2 = File.Open(exe, FileMode.Open, FileAccess.ReadWrite, FileShare.None);
        try
        {
            var sw2 = Stopwatch.StartNew();
            var failed = false;
            try { host.EnsureStopped(TimeSpan.FromMilliseconds(650)); }
            catch (IOException ex) { failed = ex.Message.Contains("仍被占用"); }
            sw2.Stop();
            Require(failed && sw2.Elapsed.TotalMilliseconds >= 600 && sw2.Elapsed.TotalSeconds < 3, $"EnsureStopped bounded timeout ({sw2.ElapsedMilliseconds}ms)");
        }
        finally { lock2.Dispose(); }

        // 3. 释放后可正常独占打开。
        using (File.Open(exe, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) { }
        Console.WriteLine("PASS lock released cleanly after retry tests");
        return 0;
    }
}`)

  execFileSync('dotnet', ['build', join(work, 'LockProbe.csproj'), '-c', 'Release', '-o', join(work, 'out'), '-p:NuGetAudit=false', '-v:q'], { cwd: repo, stdio: 'inherit', timeout: 90000 })
  const out = execFileSync(join(work, 'out/LockProbe.exe'), [work], { cwd: repo, encoding: 'utf8', timeout: 30000 })
  for (const line of out.trim().split(/\r?\n/)) console.log(line)
  assert.match(out, /EnsureStopped bounded timeout/)
})
