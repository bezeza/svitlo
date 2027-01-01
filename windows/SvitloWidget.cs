// Віджет «Світло Полтавщина» для Windows 10/11. Компілюється csc з .NET Framework 4, без сторонніх бібліотек.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Globalization;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: System.Reflection.AssemblyTitle("Світло Полтавщина")]
[assembly: System.Reflection.AssemblyVersion("1.0.0.0")]

// Стани півгодини: 0 — немає даних, 1 — світло є, 2 — немає, 3 — перемикання.
class Schedule
{
    const int None = 0, On = 1, Off = 2, Maybe = 3;

    static readonly string[] Urls = {
        "https://raw.githubusercontent.com/bezeza/svitlo/main/data/poe.json",
        "https://raw.githubusercontent.com/yaroslav2901/OE_OUTAGE_DATA/main/data/Poltavaoblenergo.json",
        "https://raw.githubusercontent.com/findme88/poltava-outage-data/main/data/Poltavaoblenergo.json",
        "https://cdn.jsdelivr.net/gh/yaroslav2901/OE_OUTAGE_DATA@main/data/Poltavaoblenergo.json"
    };
    const string EmergencyUrl = "https://raw.githubusercontent.com/bezeza/svitlo/main/data/emergency.json";

    static readonly Dictionary<string, int[]> Codes = new Dictionary<string, int[]> {
        {"yes", new[]{On,On}}, {"no", new[]{Off,Off}}, {"first", new[]{Off,On}}, {"second", new[]{On,Off}},
        {"mfirst", new[]{Maybe,On}}, {"msecond", new[]{Off,Maybe}}, {"mfirst_no", new[]{Maybe,Off}},
        {"yes_msecond", new[]{On,Maybe}}, {"maybe", new[]{Maybe,Maybe}}
    };

    IDictionary<string, object> data;
    object[] emergency = new object[0];

    public static DateTime KyivNow()
    {
        return TimeZoneInfo.ConvertTimeBySystemTimeZoneId(DateTime.UtcNow, "FLE Standard Time");
    }

    static string Get(string url)
    {
        using (var web = new WebClient())
        {
            web.Encoding = Encoding.UTF8;
            web.Headers[HttpRequestHeader.CacheControl] = "no-cache";
            return web.DownloadString(url + "?t=" + DateTime.UtcNow.Ticks);
        }
    }

    static object Parse(string text)
    {
        var json = new JavaScriptSerializer();
        json.MaxJsonLength = int.MaxValue;
        return json.DeserializeObject(text);
    }

    static object Field(object o, string name)
    {
        var map = o as IDictionary<string, object>;
        object value;
        return map != null && map.TryGetValue(name, out value) ? value : null;
    }

    // Найсвіжіше з джерел за lastUpdated, далі за кількістю днів.
    public static Schedule Load()
    {
        var best = new Schedule();
        DateTime bestStamp = DateTime.MinValue;
        foreach (var url in Urls)
        {
            try
            {
                var j = Parse(Get(url));
                var data = Field(Field(j, "fact"), "data") as IDictionary<string, object>;
                if (data == null) continue;
                DateTime stamp;
                if (!DateTime.TryParse(Convert.ToString(Field(j, "lastUpdated"), CultureInfo.InvariantCulture),
                        CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal, out stamp)) stamp = DateTime.MinValue;
                if (best.data == null || stamp > bestStamp || (stamp == bestStamp && data.Count > best.data.Count))
                {
                    best.data = data;
                    bestStamp = stamp;
                }
            }
            catch (Exception) { }
        }
        if (best.data == null) return null;
        try { best.emergency = Parse(Get(EmergencyUrl)) as object[] ?? new object[0]; }
        catch (Exception) { }
        return best;
    }

    public int[] Day(string queue, DateTime date)
    {
        var slots = new int[48];
        foreach (var entry in data)
        {
            var utc = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddSeconds(double.Parse(entry.Key, CultureInfo.InvariantCulture));
            if (TimeZoneInfo.ConvertTimeBySystemTimeZoneId(utc, "FLE Standard Time").Date != date.Date) continue;
            var group = Field(entry.Value, "GPV" + queue);
            for (int h = 1; h <= 24; h++)
            {
                var code = Field(group, h.ToString()) as string;
                int[] pair;
                if (code == null || !Codes.TryGetValue(code, out pair)) continue;
                slots[(h - 1) * 2] = pair[0];
                slots[(h - 1) * 2 + 1] = pair[1];
            }
        }
        return slots;
    }

    public string Emergency(DateTime now)
    {
        string day = now.ToString("dd-MM-yyyy", CultureInfo.InvariantCulture);
        int minute = now.Hour * 60 + now.Minute, from = int.MaxValue;
        var names = new List<string>();
        foreach (var x in emergency)
        {
            int type = Convert.ToInt32(Field(x, "unloadingtypeid"));
            if ((type != 1 && type != 2) || (Field(x, "unloaddata") as string) != day) continue;
            if (minute >= Convert.ToInt32(Field(x, "endhour")) * 60 + Convert.ToInt32(Field(x, "endminute"))) continue;
            from = Math.Min(from, Convert.ToInt32(Field(x, "beginhour")) * 60 + Convert.ToInt32(Field(x, "beginminute")));
            var name = type == 1 ? "ГАВ" : "СГАВ";
            if (!names.Contains(name)) names.Add(name);
        }
        if (names.Count == 0) return "";
        names.Sort();
        return "Аварійні (" + string.Join(", ", names.ToArray()) + ") з " + (from / 60).ToString("00") + ":" + (from % 60).ToString("00") + " — графік може не діяти";
    }
}

class Widget : Form
{
    static readonly string[] Queues = { "1.1", "1.2", "2.1", "2.2", "3.1", "3.2", "4.1", "4.2", "5.1", "5.2", "6.1", "6.2" };
    const string Key = @"Software\SvitloWidget";
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    const int W = 300, H = 196;

    static readonly Color Back = Color.FromArgb(23, 25, 31), Fore = Color.FromArgb(240, 242, 246), Dim = Color.FromArgb(150, 156, 170);
    static readonly Color[] StateColors = { Color.FromArgb(70, 74, 86), Color.FromArgb(52, 199, 89), Color.FromArgb(255, 69, 58), Color.FromArgb(255, 196, 0) };

    readonly float scale;
    readonly NotifyIcon tray = new NotifyIcon();
    readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
    string queue;
    Schedule schedule;
    DateTime loadedAt = DateTime.MinValue, triedAt = DateTime.MinValue;
    bool loading, quitting;
    IntPtr iconHandle;
    int iconState = -1;

    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr handle);
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr w, IntPtr l);

    [STAThread]
    static void Main(string[] args)
    {
        SetProcessDPIAware();
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        // --shot файл.png [черга]: намалювати віджет у картинку й вийти (перевірка під час збірки)
        if (args.Length >= 2 && args[0] == "--shot")
        {
            using (var widget = new Widget(args.Length > 2 ? args[2] : "6.2", 2f))
            {
                widget.schedule = Schedule.Load();
                if (widget.schedule == null) Environment.Exit(1);
                widget.loadedAt = DateTime.Now;
                using (var bitmap = new Bitmap(W * 2, H * 2))
                {
                    using (var g = Graphics.FromImage(bitmap)) widget.Draw(g);
                    bitmap.Save(args[1], ImageFormat.Png);
                }
            }
            return;
        }
        bool first;
        using (new Mutex(true, "SvitloPoltavaWidget", out first))
        {
            if (!first) return;
            Application.EnableVisualStyles();
            float dpi;
            using (var g = Graphics.FromHwnd(IntPtr.Zero)) dpi = g.DpiX;
            var widget = new Widget(Setting("Queue", "6.2"), dpi / 96f);
            widget.Start();
            Application.Run(widget);
        }
    }

    Widget(string queue, float scale)
    {
        this.queue = Array.IndexOf(Queues, queue) >= 0 ? queue : "6.2";
        this.scale = scale;
    }

    static string Setting(string name, string fallback)
    {
        using (var key = Registry.CurrentUser.OpenSubKey(Key))
            return key == null ? fallback : Convert.ToString(key.GetValue(name, fallback));
    }

    static void Save(string name, string value)
    {
        using (var key = Registry.CurrentUser.CreateSubKey(Key)) key.SetValue(name, value);
    }

    static bool Autostart()
    {
        using (var key = Registry.CurrentUser.OpenSubKey(RunKey)) return key != null && key.GetValue("SvitloWidget") != null;
    }

    static void SetAutostart(bool on)
    {
        using (var key = Registry.CurrentUser.CreateSubKey(RunKey))
        {
            if (on) key.SetValue("SvitloWidget", "\"" + Application.ExecutablePath + "\"");
            else key.DeleteValue("SvitloWidget", false);
        }
    }

    void Start()
    {
        Text = "Світло Полтавщина";
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        DoubleBuffered = true;
        ClientSize = new Size((int)(W * scale), (int)(H * scale));
        using (var path = Rounded(new RectangleF(0, 0, Width, Height), 14 * scale)) Region = new Region(path);
        TopMost = Setting("Top", "1") == "1";

        // на старому місці, якщо воно ще на якомусь екрані; інакше в правому нижньому куті
        var area = Screen.PrimaryScreen.WorkingArea;
        var place = new Point(area.Right - Width - 16, area.Bottom - Height - 16);
        int x, y;
        if (int.TryParse(Setting("X", ""), out x) && int.TryParse(Setting("Y", ""), out y))
            foreach (var screen in Screen.AllScreens)
                if (screen.WorkingArea.IntersectsWith(new Rectangle(x, y, Width, Height))) place = new Point(x, y);
        StartPosition = FormStartPosition.Manual;
        Location = place;

        ContextMenuStrip = BuildMenu();
        tray.ContextMenuStrip = ContextMenuStrip;
        tray.DoubleClick += delegate { Show(); Activate(); };
        SetIcon(0);
        tray.Visible = true;
        // exe могли перенести: оновлюємо шлях автозапуску
        if (Autostart()) SetAutostart(true);

        timer.Interval = 15000;
        timer.Tick += delegate { Tick(); };
        timer.Start();
        Load += delegate { Tick(); };
    }

    ContextMenuStrip BuildMenu()
    {
        var menu = new ContextMenuStrip();
        var queues = new ToolStripMenuItem("Черга");
        foreach (var q in Queues)
        {
            var item = new ToolStripMenuItem(q);
            item.Click += delegate(object sender, EventArgs e)
            {
                queue = ((ToolStripMenuItem)sender).Text;
                Save("Queue", queue);
                Tick();
            };
            queues.DropDownItems.Add(item);
        }
        queues.DropDownOpening += delegate
        {
            foreach (ToolStripMenuItem item in queues.DropDownItems) item.Checked = item.Text == queue;
        };
        menu.Items.Add(queues);
        var top = new ToolStripMenuItem("Поверх усіх вікон");
        top.Click += delegate { TopMost = !TopMost; Save("Top", TopMost ? "1" : "0"); };
        menu.Items.Add(top);
        var auto = new ToolStripMenuItem("Запускати разом із Windows");
        auto.Click += delegate { SetAutostart(!Autostart()); };
        menu.Items.Add(auto);
        menu.Items.Add("Оновити зараз", null, delegate { triedAt = loadedAt = DateTime.MinValue; Tick(); });
        menu.Items.Add("Відкрити сайт", null, delegate { System.Diagnostics.Process.Start("https://bezeza.github.io/svitlo/"); });
        menu.Items.Add("Показати / сховати", null, delegate { Visible = !Visible; });
        menu.Items.Add("Вийти", null, delegate { quitting = true; Close(); });
        menu.Opening += delegate { top.Checked = TopMost; auto.Checked = Autostart(); };
        return menu;
    }

    // Дані раз на 5 хвилин, після невдачі — за хвилину; перемальовуємо щоразу.
    void Tick()
    {
        var now = DateTime.Now;
        if (!loading && now - loadedAt > TimeSpan.FromMinutes(5) && now - triedAt > TimeSpan.FromMinutes(1))
        {
            loading = true;
            triedAt = now;
            ThreadPool.QueueUserWorkItem(delegate
            {
                var fresh = Schedule.Load();
                BeginInvoke((MethodInvoker)delegate
                {
                    loading = false;
                    if (fresh != null) { schedule = fresh; loadedAt = DateTime.Now; }
                    Refresh();
                });
            });
        }
        Refresh();
    }

    public override void Refresh()
    {
        var kyiv = Schedule.KyivNow();
        int state = schedule == null ? 0 : schedule.Day(queue, kyiv)[kyiv.Hour * 2 + kyiv.Minute / 30];
        if (state != iconState) SetIcon(state);
        var tip = "Черга " + queue + ": " + Title(state);
        tray.Text = tip.Length > 63 ? tip.Substring(0, 63) : tip;
        base.Refresh();
    }

    void SetIcon(int state)
    {
        using (var bitmap = new Bitmap(32, 32))
        {
            using (var g = Graphics.FromImage(bitmap))
            using (var brush = new SolidBrush(StateColors[state]))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.FillEllipse(brush, 2, 2, 28, 28);
            }
            var old = iconHandle;
            iconHandle = bitmap.GetHicon();
            tray.Icon = Icon.FromHandle(iconHandle);
            if (old != IntPtr.Zero) DestroyIcon(old);
        }
        iconState = state;
    }

    static string Title(int state)
    {
        return new[] { "Немає даних", "Світло є", "Світла немає", "Перемикання" }[state];
    }

    static string Span(int minutes)
    {
        int h = minutes / 60, m = minutes % 60;
        if (h == 0) return minutes + " хв";
        return h + " год" + (m > 0 ? " " + m + " хв" : "") + " (" + minutes + " хв)";
    }

    static GraphicsPath Rounded(RectangleF r, float radius)
    {
        var path = new GraphicsPath();
        float d = radius * 2;
        path.AddArc(r.X, r.Y, d, d, 180, 90);
        path.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        path.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }

    static void Write(Graphics g, string text, float size, bool bold, Color color, float x, float y)
    {
        using (var font = new Font("Segoe UI", size, bold ? FontStyle.Bold : FontStyle.Regular, GraphicsUnit.Pixel))
        using (var brush = new SolidBrush(color))
            g.DrawString(text, font, brush, x, y);
    }

    void Bar(Graphics g, int[] slots, float y, float nowX)
    {
        var bar = new RectangleF(14, y, W - 28, 14);
        using (var clip = Rounded(bar, 5))
        {
            var saved = g.Save();
            g.SetClip(clip, CombineMode.Intersect);
            for (int i = 0; i < 48; i++)
                using (var brush = new SolidBrush(StateColors[slots[i]]))
                    g.FillRectangle(brush, bar.X + i * bar.Width / 48, y, bar.Width / 48 + 0.5f, bar.Height);
            g.Restore(saved);
        }
        if (nowX >= 0)
            using (var pen = new Pen(Fore, 2)) g.DrawLine(pen, bar.X + nowX * bar.Width, y - 3, bar.X + nowX * bar.Width, y + 17);
    }

    void Draw(Graphics g)
    {
        g.ScaleTransform(scale, scale);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
        g.Clear(Back);

        var now = Schedule.KyivNow();
        int slot = now.Hour * 2 + now.Minute / 30;
        var today = schedule == null ? new int[48] : schedule.Day(queue, now);
        var tomorrow = schedule == null ? new int[48] : schedule.Day(queue, now.AddDays(1));
        int state = today[slot];

        Write(g, "Черга " + queue, 12, false, Dim, 12, 8);
        Write(g, "×", 18, false, Dim, W - 24, 2);
        using (var brush = new SolidBrush(StateColors[state])) g.FillEllipse(brush, 15, 34, 15, 15);
        Write(g, schedule == null ? "Завантажую…" : Title(state), 24, true, Fore, 36, 25);

        string when = "";
        if (state != 0)
        {
            int next = slot + 1;
            while (next < 96 && (next < 48 ? today[next] : tomorrow[next - 48]) == state) next++;
            bool unknown = next == 96 || (next < 48 ? today[next] : tomorrow[next - 48]) == 0;
            if (unknown) when = "За графіком змін поки не видно";
            else
            {
                int minutes = (int)Math.Ceiling((next * 30) - now.TimeOfDay.TotalMinutes);
                when = "До " + (next % 48 / 2).ToString("00") + ":" + (next % 2 * 30).ToString("00")
                    + (next >= 48 ? " завтра" : "") + " · ще " + Span(minutes);
            }
        }
        Write(g, when, 12.5f, false, Fore, 12, 59);

        Write(g, "Сьогодні", 11, false, Dim, 12, 82);
        Bar(g, today, 100, (float)(now.TimeOfDay.TotalMinutes / 1440));
        bool known = Array.Exists(tomorrow, delegate(int s) { return s != 0; });
        Write(g, known ? "Завтра" : "Завтра — графіка ще немає", 11, false, Dim, 12, 120);
        Bar(g, tomorrow, 138, -1);

        string emergency = schedule == null ? "" : schedule.Emergency(now);
        if (emergency != "") Write(g, emergency, 10.5f, false, StateColors[3], 12, 158);
        var updated = loadedAt == DateTime.MinValue ? "Немає зв’язку з джерелами" : "Перевірено о " + loadedAt.ToString("HH:mm");
        if (schedule == null && triedAt == DateTime.MinValue) updated = "";
        Write(g, updated, 10, false, Dim, 12, 176);
    }

    protected override void OnPaint(PaintEventArgs e) { Draw(e.Graphics); }

    // Тягнемо за будь-яке місце; хрестик ховає у трей.
    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        if (e.Button != MouseButtons.Left) return;
        if (e.X > (W - 30) * scale && e.Y < 26 * scale) { Hide(); return; }
        ReleaseCapture();
        SendMessage(Handle, 0xA1, (IntPtr)2, IntPtr.Zero);
        Save("X", Location.X.ToString());
        Save("Y", Location.Y.ToString());
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        // Alt+F4 лише ховає; вимкнення Windows і «Вийти» закривають по-справжньому
        if (e.CloseReason == CloseReason.UserClosing && !quitting) { e.Cancel = true; Hide(); return; }
        tray.Visible = false;
        base.OnFormClosing(e);
    }
}
