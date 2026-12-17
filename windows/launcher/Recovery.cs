using System;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace FlowLedger {
    // Fallback for --settings. Does not depend on the desktop payload or WebView2.
    internal static class Recovery {
        static Button ActionButton(string text) {
            return new Button {
                Text = text, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink,
                Anchor = AnchorStyles.Left | AnchorStyles.Right, Padding = new Padding(10, 4, 10, 4),
                FlatStyle = FlatStyle.Flat, FlatAppearance = { BorderSize = 0 },
                ForeColor = Color.FromArgb(0, 99, 207), BackColor = Color.White
            };
        }

        internal static void Show(UpdateService service) {
            using (var font = new Font("Microsoft YaHei UI", 10))
            using (var title = new Font(font, FontStyle.Bold))
            using (var form = new Form {
                Text = "FlowLedger · 更新设置", StartPosition = FormStartPosition.CenterScreen,
                FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false,
                AutoScaleDimensions = new SizeF(96, 96), AutoScaleMode = AutoScaleMode.Dpi,
                AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Font = font,
                BackColor = Color.FromArgb(242, 242, 247), Padding = new Padding(16)
            }) {
                var panel = new TableLayoutPanel {
                    ColumnCount = 1, Dock = DockStyle.Fill, AutoSize = true,
                    AutoSizeMode = AutoSizeMode.GrowAndShrink
                };
                panel.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
                var version = new Label { AutoSize = true, Font = title, UseMnemonic = false };
                var status = new Label {
                    AutoSize = true, UseMnemonic = false, ForeColor = Color.FromArgb(80, 85, 98),
                    Margin = new Padding(3, 5, 3, 10)
                };
                var auto = new CheckBox { Text = "自动更新", AutoSize = true, Margin = new Padding(3, 6, 3, 10) };
                var check = ActionButton("检查更新");
                check.BackColor = Color.FromArgb(0, 107, 219);
                check.ForeColor = Color.White;
                var more = ActionButton("更多选项");
                var offline = ActionButton("离线更新");
                var rollback = ActionButton("切回初始版本");
                var forget = ActionButton("清除旧版凭据");
                panel.Controls.AddRange(new Control[] {version, status, auto, check, more, offline, rollback, forget});
                form.Controls.Add(panel);

                bool expanded = false, original = false, busy = false;
                void RefreshState(string notice = null) {
                    var state = service.Snapshot();
                    original = state.rollback;
                    version.Text = "软件更新  " + state.version;
                    status.Text = notice ?? state.status;
                    auto.Checked = !original && state.autoEnabled;
                    auto.Enabled = check.Enabled = offline.Enabled = !original;
                    more.Text = expanded ? "收起选项" : "更多选项";
                    offline.Visible = rollback.Visible = expanded;
                    forget.Visible = expanded && state.legacy;
                    rollback.Text = original ? "恢复新版" : "切回初始版本";
                }
                void Save(Action change) {
                    try { change(); RefreshState(); }
                    catch (Exception) { RefreshState("操作失败，请检查本机写入权限。"); }
                }
                bool Confirm(string text) {
                    return MessageBox.Show(form, text, "FlowLedger", MessageBoxButtons.YesNo,
                        MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) == DialogResult.Yes;
                }
                async Task RunCheck(string path) {
                    if (busy || original) return;
                    busy = true;
                    panel.Enabled = false;
                    status.Text = path == null ? "正在检查更新…" : "正在验证离线包…";
                    string result;
                    try { result = await Task.Run(() => service.Check(path)); }
                    catch (Exception) { result = "更新未完成，请稍后重试。"; }
                    busy = false;
                    if (form.IsDisposed || form.Disposing) return;
                    panel.Enabled = true;
                    RefreshState(result);
                }
                // Click, rather than CheckedChanged, avoids writing while loading a snapshot.
                auto.Click += (s, e) => Save(() => service.SetAuto(auto.Checked));
                more.Click += (s, e) => { expanded = !expanded; RefreshState(); };
                check.Click += async (s, e) => await RunCheck(null);
                offline.Click += async (s, e) => {
                    using (var dialog = new OpenFileDialog {
                        Title = "选择 FlowLedger 完整发行包", Filter = "ZIP 发行包 (*.zip)|*.zip",
                        CheckFileExists = true, RestoreDirectory = true
                    }) {
                        if (dialog.ShowDialog(form) == DialogResult.OK) await RunCheck(dialog.FileName);
                    }
                };
                rollback.Click += (s, e) => {
                    if (original || Confirm("下次启动切回初始版本并暂停更新？"))
                        Save(() => service.SetRollback(!original));
                };
                forget.Click += (s, e) => {
                    if (Confirm("清除保存在本机的旧版凭据？")) Save(() => service.Forget());
                };
                form.FormClosing += (s, e) => {
                    if (busy && e.CloseReason == CloseReason.UserClosing) {
                        e.Cancel = true;
                        status.Text = "更新处理中，请等待完成后关闭。";
                    }
                };
                form.Load += (s, e) => {
                    status.MaximumSize = new Size(form.Font.Height * 20, 0);
                    status.MinimumSize = new Size(form.Font.Height * 15, 0);
                    RefreshState();
                };
                Application.Run(form);
            }
        }
    }
}
