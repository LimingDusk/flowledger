using System;
using System.IO;
using FlowLedger;

internal static class SettingsTest {
    internal static void Run(string scratch,Build current,byte[] next,byte[] signature,byte[] part) {
        string home=Path.Combine(scratch,"test-home"), root=Path.Combine(scratch,"settings");
        string app=Path.Combine(home,"app");
        Directory.CreateDirectory(Path.Combine(app,"web"));
        foreach(string from in Directory.EnumerateFiles(current.Dir,"*",SearchOption.AllDirectories))
            File.Copy(from,Path.Combine(app,Path.GetRelativePath(current.Dir,from)));
        var settings=new UpdateService(home,current.Number,root);
        var state=settings.Snapshot();
        Updates.Require(state.version=="FlowLedger  v2.0.0" && state.autoEnabled && !state.legacy && !state.rollback);
        settings.SetAuto(false);
        var nextSession=new UpdateService(home,current.Number,root);
        Updates.Require(!nextSession.Automatic && File.Exists(Path.Combine(root,"paused")));
        settings.SetRollback(true);
        nextSession.SetAuto(true);
        Updates.Require(!nextSession.Automatic && nextSession.Rollback);
        settings.SetRollback(false);
        Updates.Require(!nextSession.Automatic);
        settings.SetAuto(true);
        Updates.Require(nextSession.Automatic && !File.Exists(Path.Combine(root,"paused")));
        File.WriteAllText(Path.Combine(root,"github-read.dpapi"),"placeholder");
        Updates.Require(settings.Snapshot().legacy);
        settings.Forget();
        Updates.Require(!nextSession.Snapshot().legacy);
        string statusFile=Path.Combine(root,"update-status.txt");
        void Report(string msg)=>File.WriteAllText(statusFile,"2026-12-17 21:46:52　"+msg);
        Report("当前已是最新版本 v2.0.0。");
        Updates.Require(settings.Snapshot().status=="已是最新版本");
        Report("暂时无法更新。可继续离线使用，或选择离线 ZIP 更新。");
        Updates.Require(settings.Snapshot().tone=="error" && settings.Snapshot().status=="检查失败，请重试");
        Report("demo-user C:\\private\\synthetic.pdf");
        Updates.Require(!settings.Snapshot().status.Contains("private"));
        string versions=Path.Combine(root,"win-x64");
        Updates.Stage(current,versions,next,signature,_=>part);
        Report("当前已是最新版本 v2.0.1。");
        // A second check must not obscure an update waiting for restart.
        Updates.Require(settings.Snapshot().tone=="ready" && settings.Select().Info.version=="2.0.1");
        var restarted=new UpdateService(home,new Version("2.0.1"),root);
        Updates.Require(restarted.Snapshot().tone=="ok");
        settings.SetRollback(true);
        Updates.Require(restarted.Select().Number==current.Number && restarted.Snapshot().status=="重开后切回初始版本");
        restarted.SetRollback(false);
        Updates.Require(restarted.Select().Info.version=="2.0.1" && restarted.Automatic);
        Console.WriteLine("PASS: concise update states, immediate preferences, legacy settings, ready version and rollback.");
    }
}
