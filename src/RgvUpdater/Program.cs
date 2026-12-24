using Rgv.Offline;

internal static class Program
{
    [System.Runtime.InteropServices.DllImport("kernel32.dll")]
    private static extern bool FreeConsole();
    [STAThread]
    static int Main(string[] args)
    {
        try
        {
            if (args.Length == 0)
            {
                FreeConsole(); // 重新启动的免安装版需要独立控制台。
                ApplicationConfiguration.Initialize();
                var root = AppContext.BaseDirectory;
                if (!File.Exists(Path.Combine(root,Package.Exe)))
                {
                    using var picker = new FolderBrowserDialog { Description="选择部署目录（包含 RgvCollector.exe 和 config）", UseDescriptionForTitle=true };
                    if (picker.ShowDialog() != DialogResult.OK) return 0;
                    root = picker.SelectedPath;
                }
                Application.Run(new UpdateForm(root));
                return 0;
            }
            if (args.Length < 2) throw new ArgumentException("用法 RgvUpdater preview|apply|rollback|history|recover 部署目录 [升级包]");
            var manager = new Update(args[1],Console.WriteLine);
            if (args is ["history",_]) Console.WriteLine(manager.History());
            else if (args is ["recover",_]) manager.Recover();
            else if (args is ["rollback",_] or ["apply",_,_] or ["preview",_,_] or ["preview",_])
            {
                var file = args.Length == 3 ? args[2] : null;
                var plan = manager.Preview(file);
                Console.WriteLine(plan);
                if (args[0] != "preview") manager.Apply(file,plan);
            }
            else throw new ArgumentException("未知操作或参数数量不符。");
            return 0;
        }
        catch (Exception e)
        {
            if (args.Length == 0) MessageBox.Show(e.Message,"无法打开升级工具",MessageBoxButtons.OK,MessageBoxIcon.Error);
            else Console.Error.WriteLine(e.Message);
            return 1;
        }
    }
}

internal sealed class UpdateForm : Form
{
    private readonly Update manager;
    private readonly Label current = new() { AutoSize=true, Padding=new Padding(0,8,0,8) };
    private readonly TextBox info = new() { ReadOnly=true, Multiline=true, ScrollBars=ScrollBars.Vertical, Dock=DockStyle.Fill, BackColor=SystemColors.Window, BorderStyle=BorderStyle.FixedSingle };
    private readonly Button select = new() { Text="选择升级包…", AutoSize=true };
    private readonly Button back = new() { Text="版本回退…", AutoSize=true };
    private readonly Button history = new() { Text="升级记录", AutoSize=true };
    private readonly Button apply = new() { Text="开始升级", Enabled=false, AutoSize=true, BackColor=Color.FromArgb(37,99,235), ForeColor=Color.White, FlatStyle=FlatStyle.Flat };
    private Plan? plan;
    private string? file;
    private bool busy;
    private void Report(string line) => Invoke(() => info.AppendText(line.ReplaceLineEndings()+Environment.NewLine));
    public UpdateForm(string home)
    {
        manager = new Update(home,Report);
        Text="RGV Platform · 离线升级";
        Font = new Font("Microsoft YaHei UI",10);
        StartPosition=FormStartPosition.CenterScreen;
        ClientSize=new Size(680,430);
        MinimumSize=new Size(580,360);
        var layout = new TableLayoutPanel { Dock=DockStyle.Fill, Padding=new Padding(18), ColumnCount=1, RowCount=4 };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent,100));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.Controls.Add(new Label { Text=home,AutoSize=true,ForeColor=Color.DimGray });
        layout.Controls.Add(current);
        layout.Controls.Add(info);
        var buttons = new FlowLayoutPanel { Dock=DockStyle.Fill,AutoSize=true,Padding=new Padding(0,8,0,0) };
        buttons.Controls.AddRange([select,back,history,apply]);
        layout.Controls.Add(buttons);
        Controls.Add(layout);
        Sync();
        info.Text = manager.NeedsRecovery ? "发现未完成的升级。请先停止程序，再恢复原程序。" : "选择开发方签发的 .rgvupdate 文件，核对版本与说明后再开始。\r\n完整更新和后端增量更新会中断采集，请安排维护时间。";
        select.Click += async (_,_) => {
            using var dialog = new OpenFileDialog { Filter="RGV 离线升级包|*.rgvupdate",CheckFileExists=true };
            if (dialog.ShowDialog(this)==DialogResult.OK) await Preview(dialog.FileName);
        };
        history.Click += (_,_) => { plan=null; apply.Enabled=false; info.Text=manager.History().ReplaceLineEndings(); if (info.TextLength==0) info.Text="暂无变更记录。"; };
        back.Click += async (_,_) => {
            if (!manager.NeedsRecovery) await Preview(null);
            else if (Confirm("确认从上次备份恢复程序？当前数据保留。")) await Run(()=>manager.Recover());
        };
        apply.Click += async (_,_) => {
            var confirmed=plan;
            if (confirmed == null || !Confirm(confirmed.ToString()+"\n\n确定继续吗？")) return;
            await Run(()=>manager.Apply(file,confirmed));
        };
        FormClosing += (_,e) => { if (busy) e.Cancel=true; };
    }
    private bool Confirm(string text) => MessageBox.Show(this,text,"确认操作",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)==DialogResult.Yes;
    private void Sync()
    {
        current.Text = manager.NeedsRecovery ? "待恢复" : "当前版本    " + manager.Current;
        back.Text = manager.NeedsRecovery ? "中断恢复…" : "版本回退…";
        select.Enabled = !manager.NeedsRecovery;
        apply.Text = plan?.Rollback == true ? "确认回退" : "开始升级";
        apply.Enabled = plan != null;
    }
    private Task Preview(string? path) => Run(()=> { file=path; plan=manager.Preview(path); Report(plan.ToString()); });
    private async Task Run(Action action)
    {
        busy=true;
        plan=null;
        info.Clear();
        select.Enabled=back.Enabled=history.Enabled=apply.Enabled=false;
        UseWaitCursor=true;
        try { await Task.Run(action); }
        catch (Exception e) { info.AppendText(e.Message); }
        finally
        {
            busy=UseWaitCursor=false;
            back.Enabled=history.Enabled=true;
            try { Sync(); } catch (Exception e) { info.AppendText(Environment.NewLine+e.Message); }
        }
    }
}
