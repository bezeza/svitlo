// Віджет «Світло Полтавщина» для Windows 10/11. Компілюється csc з .NET Framework 4, без сторонніх бібліотек.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Globalization;
using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: System.Reflection.AssemblyTitle("Світло Полтавщина")]
[assembly: System.Reflection.AssemblyVersion("1.7.0.0")]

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

    class Web : WebClient
    {
        protected override WebRequest GetWebRequest(Uri address)
        {
            var request = base.GetWebRequest(address);
            request.Timeout = 10000;
            return request;
        }
    }

    static string Get(string url)
    {
        using (var web = new Web())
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

    public DateTime LoadedAt;

    static string CacheDir
    {
        get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "SvitloWidget"); }
    }

    // Найсвіжіше з джерел за lastUpdated, далі за кількістю днів.
    public static Schedule Load()
    {
        var best = new Schedule();
        string bestText = null, emergencyText = "[]";
        DateTime bestStamp = DateTime.MinValue;
        foreach (var url in Urls)
        {
            try
            {
                var text = Get(url);
                var j = Parse(text);
                var data = Field(Field(j, "fact"), "data") as IDictionary<string, object>;
                if (data == null) continue;
                DateTime stamp;
                if (!DateTime.TryParse(Convert.ToString(Field(j, "lastUpdated"), CultureInfo.InvariantCulture),
                        CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal, out stamp)) stamp = DateTime.MinValue;
                if (best.data == null || stamp > bestStamp || (stamp == bestStamp && data.Count > best.data.Count))
                {
                    best.data = data;
                    bestStamp = stamp;
                    bestText = text;
                }
            }
            catch (Exception) { }
        }
        if (best.data == null) return null;
        try
        {
            var text = Get(EmergencyUrl);
            best.emergency = Parse(text) as object[] ?? new object[0];
            emergencyText = text;
        }
        catch (Exception) { }
        best.LoadedAt = DateTime.Now;
        try
        {
            Directory.CreateDirectory(CacheDir);
            File.WriteAllText(Path.Combine(CacheDir, "schedule.json"), bestText, Encoding.UTF8);
            File.WriteAllText(Path.Combine(CacheDir, "emergency.json"), emergencyText, Encoding.UTF8);
        }
        catch (Exception) { }
        return best;
    }

    // Останні отримані дані: щоб після ввімкнення ПК без інтернету графік був одразу.
    public static Schedule Cached()
    {
        try
        {
            var file = Path.Combine(CacheDir, "schedule.json");
            var s = new Schedule();
            s.data = Field(Field(Parse(File.ReadAllText(file)), "fact"), "data") as IDictionary<string, object>;
            if (s.data == null) return null;
            s.emergency = Parse(File.ReadAllText(Path.Combine(CacheDir, "emergency.json"))) as object[] ?? new object[0];
            s.LoadedAt = File.GetLastWriteTime(file);
            return s;
        }
        catch (Exception) { return null; }
    }

    // Вигаданий день із потрібним станом зараз — для картинок під час збірки.
    public static Schedule Demo(int state, bool emergency)
    {
        var now = KyivNow();
        var days = new Dictionary<string, object>();
        string[] names = { "", "yes", "no", "maybe" };
        for (int d = 0; d < 2; d++)
        {
            var group = new Dictionary<string, object>();
            for (int h = 1; h <= 24; h++)
            {
                int far = (d * 24 + h - 1) - now.Hour;
                int kind = far == 0 ? state : (far >= 4 && (far - 4) % 7 < 3 ? (state == Off ? On : Off) : (state == Off && far < 4 ? Off : On));
                group[h.ToString()] = names[kind];
            }
            var noon = TimeZoneInfo.ConvertTimeToUtc(now.Date.AddDays(d).AddHours(12), TimeZoneInfo.FindSystemTimeZoneById("FLE Standard Time"));
            var ts = (long)(noon - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalSeconds;
            var queues = new Dictionary<string, object>();
            queues["GPV6.2"] = group;
            days[ts.ToString()] = queues;
        }
        var s = new Schedule();
        s.data = days;
        s.LoadedAt = DateTime.Now;
        if (emergency)
        {
            var day = now.ToString("dd-MM-yyyy", CultureInfo.InvariantCulture);
            var list = new List<object>();
            foreach (var type in new[] { 1, 2 })
                list.Add(new Dictionary<string, object> { { "unloadingtypeid", type }, { "unloaddata", day },
                    { "beginhour", 0 }, { "beginminute", 0 }, { "endhour", 23 }, { "endminute", 59 } });
            s.emergency = list.ToArray();
        }
        return s;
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
            // один зіпсований запис не має валити віджет
            try
            {
                int type = Convert.ToInt32(Field(x, "unloadingtypeid"));
                if ((type != 1 && type != 2) || (Field(x, "unloaddata") as string) != day) continue;
                if (minute >= Convert.ToInt32(Field(x, "endhour")) * 60 + Convert.ToInt32(Field(x, "endminute"))) continue;
                from = Math.Min(from, Convert.ToInt32(Field(x, "beginhour")) * 60 + Convert.ToInt32(Field(x, "beginminute")));
                var name = type == 1 ? "ГАВ" : "СГАВ";
                if (!names.Contains(name)) names.Add(name);
            }
            catch (FormatException) { }
        }
        if (names.Count == 0) return "";
        names.Sort();
        return "Аварійні відключення (" + string.Join(", ", names.ToArray()) + ") з " + (from / 60).ToString("00") + ":" + (from % 60).ToString("00") + "\nГрафік може не діяти";
    }
}

class DarkColors : ProfessionalColorTable
{
    static readonly Color Panel = Color.FromArgb(30, 33, 41), Hover = Color.FromArgb(52, 57, 70), Line = Color.FromArgb(58, 63, 77);
    public override Color ToolStripDropDownBackground { get { return Panel; } }
    public override Color ImageMarginGradientBegin { get { return Panel; } }
    public override Color ImageMarginGradientMiddle { get { return Panel; } }
    public override Color ImageMarginGradientEnd { get { return Panel; } }
    public override Color MenuBorder { get { return Line; } }
    public override Color MenuItemBorder { get { return Hover; } }
    public override Color MenuItemSelected { get { return Hover; } }
    public override Color SeparatorDark { get { return Line; } }
    public override Color SeparatorLight { get { return Panel; } }
    public override Color CheckBackground { get { return Hover; } }
    public override Color CheckSelectedBackground { get { return Hover; } }
    public override Color CheckPressedBackground { get { return Hover; } }
}

class Widget : Form
{
    static readonly string[] Queues = { "1.1", "1.2", "2.1", "2.2", "3.1", "3.2", "4.1", "4.2", "5.1", "5.2", "6.1", "6.2" };
    const string Key = @"Software\SvitloWidget";
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    const int W = 340, H = 340, M = 20; // картка і поле під тінь

    // кольори картки залежать від теми й прозорості, їх ставить Dress()
    static Color Fore, Dim, Faint, Upper, Lower, Rim, Chip, Notice;
    static int solid = 100; // непрозорість тла, %; текст завжди непрозорий
    static readonly Color[] StateColors = { Color.FromArgb(98, 106, 124), Color.FromArgb(48, 209, 122), Color.FromArgb(255, 86, 94), Color.FromArgb(255, 190, 46) };

    readonly float scale;
    readonly NotifyIcon tray = new NotifyIcon();
    readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
    string queue;
    Schedule schedule;
    DateTime triedAt = DateTime.MinValue;
    bool loading, quitting, hinted, stale;
    bool tucked, peeking; // сховано в трей; тимчасово показано при наведенні
    bool desk, back; // закріплено на робочому столі; чи було видно до наведення
    readonly System.Windows.Forms.Timer hover = new System.Windows.Forms.Timer();
    Point home; // місце вікна на робочому столі
    DateTime hoverSince, awaySince;
    IntPtr iconHandle;
    string iconKey;
    Strip strip; // напис біля годинника
    readonly System.Windows.Forms.Timer follow = new System.Windows.Forms.Timer();
    string head = "", tail = "", brief = "", briefTail = "";
    Color dot;

    [StructLayout(LayoutKind.Sequential)] struct POINT { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] struct SIZE { public int W, H; }
    [StructLayout(LayoutKind.Sequential, Pack = 1)] struct BLEND { public byte Op, Flags, Alpha, Format; }

    [StructLayout(LayoutKind.Sequential)] struct ICONID { public int Size; public IntPtr Window; public int Id; public Guid Guid; }
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }

    [DllImport("shell32.dll")] static extern int Shell_NotifyIconGetRect(ref ICONID id, out RECT rect);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr handle);
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int w, int h, int flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string name, string title);
    [DllImport("user32.dll", EntryPoint = "SetWindowLongW")] static extern int SetLong32(IntPtr hwnd, int index, int value);
    [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")] static extern IntPtr SetLong64(IntPtr hwnd, int index, IntPtr value);
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr hWnd);
    [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr hWnd, IntPtr dc);
    [DllImport("user32.dll")] static extern bool UpdateLayeredWindow(IntPtr hwnd, IntPtr screen, IntPtr place, ref SIZE size, IntPtr source, ref POINT origin, int key, ref BLEND blend, int flags);
    [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr obj);
    [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr obj);

    [STAThread]
    static void Main(string[] args)
    {
        SetProcessDPIAware();
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        // для збірки: --icon файл.ico та --shot тека
        if (args.Length == 2 && args[0] == "--icon") { WriteIcon(args[1]); return; }
        if (args.Length == 2 && args[0] == "--shot") { Shots(args[1]); return; }

        Replace();
        bool first;
        using (new Mutex(true, "SvitloPoltavaWidget", out first))
        using (var show = new EventWaitHandle(false, EventResetMode.AutoReset, "SvitloPoltavaShow"))
        {
            // другий запуск показує вже відкритий віджет
            if (!first) { show.Set(); return; }
            Application.EnableVisualStyles();
            float dpi;
            using (var g = Graphics.FromHwnd(IntPtr.Zero)) dpi = g.DpiX;
            var widget = new Widget(Setting("Queue", "6.2"), dpi / 96f);
            widget.Start();
            var handle = widget.Handle;
            widget.Layer();
            widget.Tick();
            ThreadPool.RegisterWaitForSingleObject(show, delegate
            {
                widget.BeginInvoke((MethodInvoker)delegate { widget.Pin(); });
            }, null, -1, false);
            Application.Run(widget);
        }
    }

    static Version Mine { get { return Assembly.GetExecutingAssembly().GetName().Version; } }

    static Version VersionOf(string path)
    {
        var v = FileVersionInfo.GetVersionInfo(path);
        return new Version(v.FileMajorPart, v.FileMinorPart, v.FileBuildPart, v.FilePrivatePart);
    }

    // Запустили новішу версію — стару закриваємо самі, без «Вийти» вручну.
    static void Replace()
    {
        var self = Process.GetCurrentProcess();
        foreach (var other in Process.GetProcesses())
        {
            if (other.Id == self.Id || other.SessionId != self.SessionId
                || !other.ProcessName.StartsWith("SvitloWidget", StringComparison.OrdinalIgnoreCase)) continue;
            try
            {
                if (VersionOf(other.MainModule.FileName) >= Mine) continue;
                other.Kill();
                other.WaitForExit(5000);
            }
            catch (Exception) { } // вже закрився або чужий процес — тоді просто покажеться він
        }
    }

    static bool WindowsLight()
    {
        using (var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"))
            return key != null && Convert.ToInt32(key.GetValue("AppsUseLightTheme", 0)) == 1;
    }

    static void Dress(string theme, int percent)
    {
        solid = Math.Max(40, Math.Min(percent, 100));
        if (theme == "auto") theme = WindowsLight() ? "light" : "dark";
        bool light = theme == "light", blue = theme == "blue";
        Fore = light ? Color.FromArgb(22, 26, 36) : Color.FromArgb(244, 246, 250);
        Dim = light ? Color.FromArgb(82, 90, 108) : blue ? Color.FromArgb(166, 188, 220) : Color.FromArgb(142, 150, 168);
        Faint = light ? Color.FromArgb(118, 126, 144) : blue ? Color.FromArgb(120, 146, 186) : Color.FromArgb(94, 102, 120);
        Upper = light ? Color.FromArgb(253, 254, 255) : blue ? Color.FromArgb(32, 64, 108) : Color.FromArgb(34, 37, 48);
        Lower = light ? Color.FromArgb(232, 236, 244) : blue ? Color.FromArgb(14, 28, 56) : Color.FromArgb(17, 18, 25);
        Rim = light ? Color.FromArgb(40, 0, 0, 0) : Color.FromArgb(34, 255, 255, 255);
        Chip = light ? Color.FromArgb(18, 0, 0, 0) : Color.FromArgb(26, 255, 255, 255);
        Notice = light ? Color.FromArgb(150, 92, 0) : StateColors[3];
    }

    // Колір тла з урахуванням прозорості.
    static Color Thin(Color color)
    {
        return Color.FromArgb(color.A * solid / 100, color);
    }

    // Для збірки: теми й прозорість на строкатих шпалерах.
    static void ThemeSheet(string path, Schedule sample)
    {
        var themes = new[] { "dark", "light", "blue", "dark", "light", "blue" };
        using (var widget = new Widget("6.2", 1f))
        using (var sheet = new Bitmap((W + 2 * M) * 3, (H + 2 * M) * 2))
        using (var g = Graphics.FromImage(sheet))
        {
            widget.schedule = sample;
            using (var wall = new LinearGradientBrush(new Rectangle(0, 0, sheet.Width, sheet.Height), Color.FromArgb(120, 190, 255), Color.FromArgb(20, 60, 170), 35f))
                g.FillRectangle(wall, 0, 0, sheet.Width, sheet.Height);
            for (int i = 0; i < themes.Length; i++)
            {
                Dress(themes[i], i < 3 ? 100 : 70);
                using (var card = widget.Render()) g.DrawImage(card, (i % 3) * (W + 2 * M), i / 3 * (H + 2 * M), card.Width, card.Height);
            }
            sheet.Save(path, ImageFormat.Png);
        }
    }

    static void Shots(string folder)
    {
        ThemeSheet(Path.Combine(folder, "themes.png"), Schedule.Demo(1, true));
        Dress("dark", 100);
        TraySheet(Path.Combine(folder, "tray.png"));
        var names = new[] { "on", "off", "maybe", "emergency", "live" };
        foreach (var name in names)
            using (var widget = new Widget("6.2", 2f))
            {
                widget.schedule = name == "live" ? Schedule.Load()
                    : Schedule.Demo(name == "off" ? 2 : name == "maybe" ? 3 : 1, name == "emergency");
                if (widget.schedule == null) Environment.Exit(1);
                using (var bitmap = widget.Render()) bitmap.Save(Path.Combine(folder, name + ".png"), ImageFormat.Png);
            }
    }

    Widget(string queue, float scale)
    {
        this.queue = Array.IndexOf(Queues, queue) >= 0 ? queue : "6.2";
        this.scale = scale;
    }

    protected override CreateParams CreateParams
    {
        get
        {
            var p = base.CreateParams;
            p.ExStyle |= 0x80000 | 0x80; // прозорість по пікселях; не показувати в Alt+Tab
            return p;
        }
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
            if (on) key.SetValue("SvitloWidget", "\"" + (File.Exists(Installed) ? Installed : Application.ExecutablePath) + "\"");
            else key.DeleteValue("SvitloWidget", false);
        }
    }

    static string Installed
    {
        get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "SvitloWidget", "SvitloWidget.exe"); }
    }

    // Щоб завантажений файл можна було видалити чи перенести, а віджет і далі запускався.
    static void Install()
    {
        if (string.Equals(Application.ExecutablePath, Installed, StringComparison.OrdinalIgnoreCase)) return;
        try
        {
            // старий завантажений файл не має затирати новішу встановлену версію
            if (File.Exists(Installed) && VersionOf(Installed) > Mine) return;
            Directory.CreateDirectory(Path.GetDirectoryName(Installed));
            File.Copy(Application.ExecutablePath, Installed, true);
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    void Start()
    {
        Text = "Світло Полтавщина";
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        ClientSize = new Size((int)((W + 2 * M) * scale), (int)((H + 2 * M) * scale));
        desk = Setting("Desk", "0") == "1";

        // на старому місці, якщо воно ще на якомусь екрані; інакше в правому нижньому куті
        var area = Screen.PrimaryScreen.WorkingArea;
        var place = new Point(area.Right - Width, area.Bottom - Height);
        int x, y;
        if (int.TryParse(Setting("X", ""), out x) && int.TryParse(Setting("Y", ""), out y))
            foreach (var screen in Screen.AllScreens)
                if (screen.WorkingArea.IntersectsWith(new Rectangle(x + Width / 3, y + Height / 3, Width / 3, Height / 3))) place = new Point(x, y);
        StartPosition = FormStartPosition.Manual;
        Location = place;
        home = place;
        tucked = Setting("Hidden", "0") == "1";

        ContextMenuStrip = BuildMenu();
        tray.ContextMenuStrip = ContextMenuStrip;
        tray.MouseClick += delegate(object sender, MouseEventArgs e) { if (e.Button == MouseButtons.Left) Toggle(); };
        tray.MouseMove += delegate { Hovered(); };
        hover.Interval = 100;
        hover.Tick += delegate { Watch(); };
        SetIcon(0, "");
        tray.Visible = true;
        // поставив і забув: копія в себе, а першого разу ще й автозапуск
        Install();
        if (Setting("Installed", "") == "")
        {
            SetAutostart(true);
            Save("Installed", "1");
            // черга в кожного своя, а мовчки показана чужа вводить в оману
            if (Setting("Queue", "") == "")
                tray.ShowBalloonTip(15000, "Перевірте свою чергу", "Зараз показую чергу " + queue + ". Змінити: правою кнопкою по значку → «Черга».", ToolTipIcon.Info);
        }
        else if (Autostart()) SetAutostart(true);
        follow.Interval = 500;
        follow.Tick += delegate { Place(); };
        follow.Start();
        schedule = Schedule.Cached();

        timer.Interval = 10000;
        timer.Tick += delegate { Tick(); };
        timer.Start();
        Shown += delegate { Tick(); };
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
        top.Click += delegate { Save("Top", Setting("Top", "1") == "1" ? "0" : "1"); Layer(); };
        menu.Items.Add(top);
        var fix = new ToolStripMenuItem("Закріпити на робочому столі");
        fix.Click += delegate
        {
            desk = !desk;
            Save("Desk", desk ? "1" : "0");
            if (desk) Pin();
            else { Layer(); Redraw(); }
        };
        menu.Items.Add(fix);
        var label = new ToolStripMenuItem("Напис біля годинника");
        label.Click += delegate { Save("Strip", Setting("Strip", "1") == "1" ? "0" : "1"); Place(); };
        menu.Items.Add(label);
        var warn = new ToolStripMenuItem("Попереджати про відключення");
        foreach (var value in new[] { 0, 15, 30, 60 })
        {
            int lead = value;
            var item = new ToolStripMenuItem(lead == 0 ? "Не попереджати" : "За " + lead + " хв");
            item.Tag = lead.ToString();
            item.Click += delegate { Save("Lead", lead.ToString()); Redraw(); };
            warn.DropDownItems.Add(item);
        }
        menu.Items.Add(warn);
        var looks = new ToolStripMenuItem("Тема");
        var names = new[] { "auto", "dark", "light", "blue" };
        var titles = new[] { "Як у Windows", "Темна", "Світла", "Синя" };
        for (int i = 0; i < names.Length; i++)
        {
            var item = new ToolStripMenuItem(titles[i]);
            item.Tag = names[i];
            item.Click += delegate(object sender, EventArgs e) { Save("Theme", (string)((ToolStripMenuItem)sender).Tag); Redraw(); };
            looks.DropDownItems.Add(item);
        }
        menu.Items.Add(looks);
        var glass = new ToolStripMenuItem("Прозорість");
        foreach (var value in new[] { 100, 85, 70, 55 })
        {
            int percent = value;
            var item = new ToolStripMenuItem(percent == 100 ? "Без прозорості" : (100 - percent) + " %");
            item.Tag = percent.ToString();
            item.Click += delegate { Save("Solid", percent.ToString()); Redraw(); };
            glass.DropDownItems.Add(item);
        }
        menu.Items.Add(glass);
        var auto = new ToolStripMenuItem("Запускати разом із Windows");
        auto.Click += delegate { SetAutostart(!Autostart()); };
        menu.Items.Add(auto);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Оновити зараз", null, delegate { triedAt = DateTime.MinValue; Fetch(); });
        menu.Items.Add("Відкрити сайт", null, delegate { Process.Start("https://bezeza.github.io/svitlo/"); });
        menu.Items.Add("Показати / сховати", null, delegate { Toggle(); });
        menu.Items.Add("Вийти", null, delegate { quitting = true; tray.Visible = false; Application.Exit(); });
        menu.Opening += delegate
        {
            top.Checked = !desk && Setting("Top", "1") == "1";
            top.Enabled = !desk;
            fix.Checked = desk;
            label.Checked = Setting("Strip", "1") == "1";
            foreach (ToolStripMenuItem item in warn.DropDownItems) item.Checked = (string)item.Tag == Setting("Lead", "30");
            foreach (ToolStripMenuItem item in looks.DropDownItems) item.Checked = (string)item.Tag == Setting("Theme", "auto");
            foreach (ToolStripMenuItem item in glass.DropDownItems) item.Checked = (string)item.Tag == Setting("Solid", "100");
            auto.Checked = Autostart();
        };
        menu.Renderer = new ToolStripProfessionalRenderer(new DarkColors());
        menu.Font = new Font("Segoe UI", 9.5f);
        Colorize(menu.Items);
        return menu;
    }

    static void Colorize(ToolStripItemCollection items)
    {
        foreach (ToolStripItem item in items)
        {
            item.ForeColor = Color.FromArgb(244, 246, 250);
            var parent = item as ToolStripMenuItem;
            if (parent != null && parent.HasDropDownItems) Colorize(parent.DropDownItems);
        }
    }

    // Запуск одразу в треї, якщо минулого разу віджет сховали.
    protected override void SetVisibleCore(bool value)
    {
        base.SetVisibleCore(value && !tucked);
    }

    protected override bool ShowWithoutActivation { get { return true; } }

    // Лежить на робочому столі: під усіма вікнами, не тягнеться й не забирає фокус.
    bool Resting { get { return desk && !peeking; } }

    void Layer()
    {
        TopMost = peeking || (!desk && Setting("Top", "1") == "1");
        // власник «робочий стіл» — щоб не зникав після «Згорнути все»
        var owner = Resting ? FindWindow("Progman", null) : IntPtr.Zero;
        if (IntPtr.Size == 8) SetLong64(Handle, -8, owner);
        else SetLong32(Handle, -8, owner.ToInt32());
        if (Resting) SetWindowPos(Handle, (IntPtr)1, 0, 0, 0, 0, 0x13);
    }

    protected override void WndProc(ref Message m)
    {
        if (Resting && m.Msg == 0x46) Marshal.WriteIntPtr(m.LParam, IntPtr.Size, (IntPtr)1); // завжди вниз
        if (Resting && m.Msg == 0x21) { m.Result = (IntPtr)3; return; } // клік не активує
        base.WndProc(ref m);
    }

    // Показати на своєму місці й залишити.
    void Pin()
    {
        if (peeking) Location = home;
        Settle();
        Show();
        Activate();
        Redraw();
    }

    // Кінець «підглядання»: вікно більше не тимчасове і не сховане.
    void Settle()
    {
        hover.Stop();
        peeking = tucked = false;
        Layer();
        Save("Hidden", "0");
    }

    void Tuck()
    {
        tucked = true;
        Hide();
        Save("Hidden", "1");
        Redraw();
    }

    void Toggle()
    {
        if (Visible && !peeking) Tuck();
        else Pin();
    }

    // Чи курсор справді над нашим значком (Windows знає, де він, зокрема під стрілкою ^).
    bool OnIcon()
    {
        const BindingFlags hidden = BindingFlags.Instance | BindingFlags.NonPublic;
        var window = (NativeWindow)typeof(NotifyIcon).GetField("window", hidden).GetValue(tray);
        var id = new ICONID { Window = window.Handle, Id = (int)typeof(NotifyIcon).GetField("id", hidden).GetValue(tray) };
        id.Size = Marshal.SizeOf(id);
        RECT r;
        if (strip != null && strip.Visible && strip.Bounds.Contains(Cursor.Position)) return true;
        return Shell_NotifyIconGetRect(ref id, out r) == 0
            && Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom).Contains(Cursor.Position);
    }

    void Hovered()
    {
        if (Visible && !peeking && !desk) return;
        if (hover.Enabled || !OnIcon()) return;
        hoverSince = DateTime.Now;
        hover.Start();
    }

    // Показуємо, коли курсор затримався на значку; ховаємо, коли пішов і зі значка, і з вікна.
    void Watch()
    {
        var at = Cursor.Position;
        bool onIcon = OnIcon();
        if (!peeking)
        {
            if (!onIcon) { hover.Stop(); return; }
            if (DateTime.Now - hoverSince < TimeSpan.FromMilliseconds(300)) return;
            var area = Screen.FromPoint(at).WorkingArea;
            home = Location;
            back = Visible;
            peeking = true;
            tucked = false;
            Location = new Point(Math.Max(area.Left, Math.Min(at.X - Width / 2, area.Right - Width)),
                at.Y > area.Top + area.Height / 2 ? area.Bottom - Height : area.Top);
            Layer();
            awaySince = DateTime.Now;
            Show();
            Redraw();
            return;
        }
        if (onIcon || Bounds.Contains(at) || ContextMenuStrip.Visible) { awaySince = DateTime.Now; return; }
        if (DateTime.Now - awaySince < TimeSpan.FromMilliseconds(600)) return;
        hover.Stop();
        peeking = false;
        tucked = !back;
        if (tucked) Hide();
        Location = home;
        Layer();
        Redraw();
    }

    // Дані раз на 5 хвилин, після невдачі — за хвилину; перемальовуємо щоразу.
    void Tick()
    {
        if (schedule == null || DateTime.Now - schedule.LoadedAt > TimeSpan.FromMinutes(5)) Fetch();
        Redraw();
    }

    void Fetch()
    {
        if (loading || DateTime.Now - triedAt < TimeSpan.FromMinutes(1)) return;
        loading = true;
        triedAt = DateTime.Now;
        ThreadPool.QueueUserWorkItem(delegate
        {
            var fresh = Schedule.Load();
            BeginInvoke((MethodInvoker)delegate
            {
                loading = false;
                stale = fresh == null;
                if (fresh != null) schedule = fresh;
                Redraw();
            });
        });
    }

    void Redraw()
    {
        var kyiv = Schedule.KyivNow();
        var all = Slots(kyiv);
        int state = all[kyiv.Hour * 2 + kyiv.Minute / 30];
        int target = Target(all, kyiv.Hour * 2 + kyiv.Minute / 30);
        int minutes = target < 0 ? -1 : (int)Math.Ceiling(target * 30 - kyiv.TimeOfDay.TotalMinutes);
        SetIcon(state, minutes < 0 ? "" : Short(minutes));
        Words(all, state, target, minutes, kyiv);
        Warn(all, kyiv);
        var tip = "Черга " + queue + ": " + Title(state);
        // у схованому стані замість підказки спливає сам віджет
        tray.Text = tucked || peeking || desk ? "" : tip;
        if (!IsHandleCreated || !Visible) return;

        int percent;
        if (!int.TryParse(Setting("Solid", "100"), out percent)) percent = 100;
        Dress(Setting("Theme", "auto"), percent);
        using (var bitmap = Render()) Present(Handle, bitmap);
    }

    // Віддає картинку прозорому вікну.
    static void Present(IntPtr window, Bitmap bitmap)
    {
        var screen = GetDC(IntPtr.Zero);
        var memory = CreateCompatibleDC(screen);
        var handle = bitmap.GetHbitmap(Color.FromArgb(0));
        var old = SelectObject(memory, handle);
        var size = new SIZE { W = bitmap.Width, H = bitmap.Height };
        var origin = new POINT();
        var blend = new BLEND { Alpha = 255, Format = 1 };
        UpdateLayeredWindow(window, screen, IntPtr.Zero, ref size, memory, ref origin, 0, ref blend, 2);
        SelectObject(memory, old);
        DeleteObject(handle);
        DeleteDC(memory);
        ReleaseDC(IntPtr.Zero, screen);
    }

    // Значок: блискавка в колі кольору стану.
    static Bitmap Badge(int size, Color color)
    {
        var bitmap = new Bitmap(size, size, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(bitmap))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (var brush = new SolidBrush(color)) g.FillEllipse(brush, 0.5f, 0.5f, size - 1, size - 1);
            Bolt(g, new RectangleF(0, 0, size, size), Color.White);
        }
        return bitmap;
    }

    static void Bolt(Graphics g, RectangleF r, Color color)
    {
        float[,] p = { { .57f, .16f }, { .30f, .55f }, { .47f, .55f }, { .42f, .84f }, { .70f, .43f }, { .52f, .43f } };
        var points = new PointF[6];
        for (int i = 0; i < 6; i++) points[i] = new PointF(r.X + p[i, 0] * r.Width, r.Y + p[i, 1] * r.Height);
        using (var brush = new SolidBrush(color)) g.FillPolygon(brush, points);
    }

    static void WriteIcon(string path)
    {
        int[] sizes = { 16, 32, 48, 256 };
        var images = new List<byte[]>();
        foreach (var size in sizes)
            using (var bitmap = Badge(size, Color.FromArgb(255, 176, 32)))
            using (var stream = new MemoryStream())
            {
                bitmap.Save(stream, ImageFormat.Png);
                images.Add(stream.ToArray());
            }
        using (var w = new BinaryWriter(File.Create(path)))
        {
            w.Write((short)0); w.Write((short)1); w.Write((short)sizes.Length);
            int offset = 6 + 16 * sizes.Length;
            for (int i = 0; i < sizes.Length; i++)
            {
                w.Write((byte)(sizes[i] % 256)); w.Write((byte)(sizes[i] % 256)); w.Write((short)0);
                w.Write((short)1); w.Write((short)32); w.Write(images[i].Length); w.Write(offset);
                offset += images[i].Length;
            }
            foreach (var image in images) w.Write(image);
        }
    }

    // Сьогодні й завтра півгодинами.
    int[] Slots(DateTime now)
    {
        var all = new int[96];
        if (schedule == null) return all;
        schedule.Day(queue, now).CopyTo(all, 0);
        schedule.Day(queue, now.AddDays(1)).CopyTo(all, 48);
        return all;
    }

    // Хвилини до зміни за графіком (next — півгодина, з якої буде інакше); -1 — невідомо.
    static int Countdown(int[] all, DateTime now, out int next)
    {
        int slot = now.Hour * 2 + now.Minute / 30, state = all[slot];
        next = slot + 1;
        while (next < 96 && all[next] == state) next++;
        if (state == 0 || next >= 96 || all[next] == 0) return -1;
        return (int)Math.Ceiling(next * 30 - now.TimeOfDay.TotalMinutes);
    }

    // Головна зміна: без світла — коли його точно дадуть, інакше — перша зміна; -1 — невідомо.
    static int Target(int[] all, int slot)
    {
        int state = all[slot];
        if (state == 0) return -1;
        for (int i = slot + 1; i < 96 && all[i] != 0; i++)
            if (state == 2 ? all[i] == 1 : all[i] != state) return i;
        return -1;
    }

    // Слот, з якого світло можуть вимкнути протягом lead хвилин; -1 — попереджати нема про що.
    static int Soon(int[] all, DateTime now, int lead)
    {
        int slot = now.Hour * 2 + now.Minute / 30;
        if (all[slot] != 1) return -1;
        for (int i = slot + 1; i < 96 && i * 30 - now.TimeOfDay.TotalMinutes <= lead; i++)
        {
            if (all[i] == 0) return -1;
            if (all[i] != 1) return i;
        }
        return -1;
    }

    void Warn(int[] all, DateTime now)
    {
        int lead;
        int.TryParse(Setting("Lead", "30"), out lead);
        int slot = Soon(all, now, lead);
        if (slot < 0) return;
        var when = now.Date.AddMinutes(slot * 30).ToString("yyyyMMddHHmm");
        var key = queue + " " + when;
        if (Setting("Warned", "") == key) return; // про це вже сказали
        Save("Warned", key);
        int minutes = (int)Math.Ceiling(slot * 30 - now.TimeOfDay.TotalMinutes);
        tray.ShowBalloonTip(10000, "Скоро можуть вимкнути світло",
            "Черга " + queue + ": о " + Clock(slot) + ", через " + Long(minutes) + ".", ToolTipIcon.Warning);
    }

    static string Long(int minutes)
    {
        int h = minutes / 60, m = minutes % 60;
        return h == 0 ? m + " хв" : m == 0 ? h + " год" : h + " год " + m + " хв";
    }

    // Два рядки біля годинника.
    void Words(int[] all, int state, int target, int minutes, DateTime now)
    {
        dot = StateColors[state];
        if (schedule != null && schedule.Emergency(now) != "")
        {
            head = "Аварійні відключення";
            tail = "графік може не діяти";
            dot = StateColors[3];
        }
        else if (state == 0) { head = "Світло"; tail = "немає даних"; }
        else if (target < 0) { head = Title(state); tail = "змін поки не видно"; }
        else
        {
            head = (state == 2 ? "Світло о " : state == 3 ? "Перемикання до " : all[target] == 2 ? "Вимкнуть о " : "Перемикання о ") + Clock(target);
            tail = "ще " + Long(minutes);
        }
        // коротко — коли на панелі тісно
        bool timed = target >= 0 && head != "Аварійні відключення";
        brief = timed ? Clock(target) : "";
        briefTail = timed ? Short(minutes) + (minutes < 100 ? " хв" : "") : "";
        Place();
    }

    void Place()
    {
        // перезапуск провідника знищує вікно разом із панеллю — створюємо нове
        if (strip != null && strip.Made && !strip.IsHandleCreated) { strip.Dispose(); strip = null; }
        if (Setting("Strip", "1") != "1") { if (strip != null) strip.Hide(); return; }
        if (strip == null) strip = new Strip(this);
        strip.Follow();
    }

    // На значку місця на два-три знаки: до 99 — хвилини, далі — повні години.
    static string Short(int minutes)
    {
        return minutes < 100 ? minutes.ToString() : minutes / 60 + "г";
    }

    // Значок у треї: колір стану й час до зміни; без часу — блискавка.
    static Bitmap TrayImage(int size, int state, string text)
    {
        if (text == "") return Badge(size, StateColors[state]);
        var bitmap = new Bitmap(size, size, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(bitmap))
        using (var number = new GraphicsPath())
        using (var family = new FontFamily("Segoe UI"))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            Fill(g, new RectangleF(0, 0, size, size), size / 5f, StateColors[state]);
            number.AddString(text, family, (int)FontStyle.Bold, 100, PointF.Empty, StringFormat.GenericTypographic);
            var b = number.GetBounds();
            // цифри на весь значок, але не розтягнуті в ширину
            float tall = size * 0.72f / b.Height, wide = Math.Min(tall, size * 0.9f / b.Width);
            using (var place = new Matrix(wide, 0, 0, tall, (size - b.Width * wide) / 2 - b.X * wide, (size - b.Height * tall) / 2 - b.Y * tall))
                number.Transform(place);
            // на червоному білі цифри, на зеленому й жовтому темні — так контрастніше
            using (var brush = new SolidBrush(state == 2 ? Color.White : Color.FromArgb(17, 18, 25))) g.FillPath(brush, number);
        }
        return bitmap;
    }

    void SetIcon(int state, string text)
    {
        if (iconKey == state + text) return;
        iconKey = state + text;
        using (var bitmap = TrayImage(SystemInformation.SmallIconSize.Width, state, text))
        {
            var old = iconHandle;
            iconHandle = bitmap.GetHicon();
            tray.Icon = Icon.FromHandle(iconHandle);
            if (old != IntPtr.Zero) DestroyIcon(old);
        }
    }

    // Для збірки: як виглядає значок на темній і світлій панелі (збільшено вчетверо).
    static void TraySheet(string path)
    {
        int[] states = { 2, 2, 1, 1, 3, 0 };
        string[] texts = { "45", "2г", "25", "11г", "30", "" };
        int[] sizes = { 16, 24, 32 };
        using (var sheet = new Bitmap(states.Length * 40 * 4, sizes.Length * 2 * 40 * 4))
        using (var g = Graphics.FromImage(sheet))
        {
            g.InterpolationMode = InterpolationMode.NearestNeighbor;
            g.PixelOffsetMode = PixelOffsetMode.Half;
            for (int row = 0; row < sizes.Length * 2; row++)
            {
                using (var panel = new SolidBrush(row < sizes.Length ? Color.FromArgb(32, 32, 32) : Color.FromArgb(238, 238, 238)))
                    g.FillRectangle(panel, 0, row * 160, sheet.Width, 160);
                int size = sizes[row % sizes.Length];
                for (int i = 0; i < states.Length; i++)
                    using (var icon = TrayImage(size, states[i], texts[i]))
                        g.DrawImage(icon, i * 160 + (160 - size * 4) / 2, row * 160 + (160 - size * 4) / 2, size * 4, size * 4);
            }
            sheet.Save(path, ImageFormat.Png);
        }
    }

    static string Title(int state)
    {
        return new[] { "Немає даних", "Світло є", "Світла немає", "Перемикання" }[state];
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

    static void Fill(Graphics g, RectangleF r, float radius, Color color)
    {
        using (var path = Rounded(r, radius))
        using (var brush = new SolidBrush(color)) g.FillPath(brush, path);
    }

    // Пише рядок і повертає його ширину; anchor: 0 — x це лівий край, 1 — правий, 0.5 — середина.
    static float Write(Graphics g, string text, string family, float size, Color color, float x, float y, float anchor = 0)
    {
        using (var font = new Font(family, size, FontStyle.Regular, GraphicsUnit.Pixel))
        using (var brush = new SolidBrush(color))
        {
            float width = g.MeasureString(text, font, 1000, StringFormat.GenericTypographic).Width;
            g.DrawString(text, font, brush, x - width * anchor, y, StringFormat.GenericTypographic);
            return width;
        }
    }

    const string Regular = "Segoe UI", Semi = "Segoe UI Semibold", Light = "Segoe UI Light";

    static void Bar(Graphics g, int[] slots, float y, float height, float now)
    {
        var bar = new RectangleF(22, y, W - 44, height);
        using (var clip = Rounded(bar, height / 2))
        {
            var saved = g.Save();
            g.SetClip(clip, CombineMode.Intersect);
            g.SmoothingMode = SmoothingMode.None;
            for (int i = 0; i < 48; i++)
            {
                var color = StateColors[slots[i]];
                // минуле приглушене
                if (now >= 0 && (i + 1) / 48f <= now) color = Color.FromArgb(85, color);
                using (var brush = new SolidBrush(color))
                {
                    float left = bar.X + i * bar.Width / 48, right = bar.X + (i + 1) * bar.Width / 48;
                    g.FillRectangle(brush, left, y, right - left, height);
                }
            }
            g.Restore(saved);
        }
        if (now < 0) return;
        float x = bar.X + now * bar.Width;
        Fill(g, new RectangleF(x - 2.5f, y - 4, 5, height + 8), 2.5f, Lower);
        Fill(g, new RectangleF(x - 1.25f, y - 3, 2.5f, height + 6), 1.25f, Fore);
    }

    static string Clock(int slot)
    {
        return (slot % 48 / 2).ToString("00") + ":" + (slot % 2 * 30).ToString("00");
    }

    // Наступні два відключення: «19:30–22:00, завтра 01:00–03:00».
    static string Upcoming(int[] all, int slot)
    {
        var found = new List<string>();
        int i = slot;
        while (i < 96 && all[i] == 2) i++;
        while (i < 96 && found.Count < 2)
        {
            if (all[i] != 2) { i++; continue; }
            int from = i;
            while (i < 96 && all[i] == 2) i++;
            found.Add((from >= 48 ? "завтра " : "") + Clock(from) + "–" + (i % 48 == 0 ? "24:00" : Clock(i)));
        }
        return found.Count == 0 ? "" : string.Join(", ", found.ToArray());
    }

    Bitmap Render()
    {
        var bitmap = new Bitmap((int)((W + 2 * M) * scale), (int)((H + 2 * M) * scale), PixelFormat.Format32bppPArgb);
        using (var g = Graphics.FromImage(bitmap))
        {
            g.ScaleTransform(scale, scale);
            g.TranslateTransform(M, M);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
            Draw(g);
        }
        return bitmap;
    }

    void Draw(Graphics g)
    {
        var now = Schedule.KyivNow();
        int slot = now.Hour * 2 + now.Minute / 30;
        var all = Slots(now);
        int[] today = new int[48], tomorrow = new int[48];
        Array.Copy(all, 0, today, 0, 48);
        Array.Copy(all, 48, tomorrow, 0, 48);
        int state = today[slot];
        var accent = StateColors[state];

        // тінь, картка, відблиск кольору стану
        var card = new RectangleF(0, 0, W, H);
        var outside = g.Save();
        using (var path = Rounded(card, 20)) g.SetClip(path, CombineMode.Exclude);
        for (int i = M; i > 0; i -= 2) Fill(g, new RectangleF(-i, -i + 5, W + 2 * i, H + 2 * i), 20 + i, Thin(Color.FromArgb(8, 0, 0, 0)));
        g.Restore(outside);
        using (var path = Rounded(card, 20))
        {
            using (var back = new LinearGradientBrush(card, Thin(Upper), Thin(Lower), 90f))
                g.FillPath(back, path);
            var saved = g.Save();
            g.SetClip(path, CombineMode.Intersect);
            using (var glow = new GraphicsPath())
            {
                glow.AddEllipse(-110, -130, 330, 300);
                using (var brush = new PathGradientBrush(glow))
                {
                    brush.CenterColor = Thin(Color.FromArgb(62, accent));
                    brush.SurroundColors = new[] { Color.FromArgb(0, accent) };
                    g.FillPath(brush, glow);
                }
            }
            g.Restore(saved);
            using (var edge = new Pen(Rim, 1)) g.DrawPath(edge, path);
        }

        // шапка
        Write(g, "СВІТЛО ПОЛТАВЩИНА", Semi, 10.5f, Dim, 22, 18);
        Fill(g, new RectangleF(W - 104, 13, 56, 23), 11.5f, Chip);
        Write(g, "черга " + queue, Semi, 11, Fore, W - 76, 17, 0.5f);
        if (!Resting) using (var pen = new Pen(Dim, 1.5f))
        {
            g.DrawLine(pen, W - 32, 20, W - 23, 29);
            g.DrawLine(pen, W - 23, 20, W - 32, 29);
        }

        // стан
        Fill(g, new RectangleF(18, 48, 52, 52), 26, Color.FromArgb(40, accent));
        using (var badge = Badge(128, accent)) g.DrawImage(badge, 24, 54, 40, 40);
        var title = schedule == null ? (stale ? "Немає зв’язку" : "Завантажую…") : Title(state);
        Write(g, title, Semi, 25, Fore, 84, 51);

        int next;
        int minutes = Countdown(all, now, out next);
        bool known = minutes >= 0;
        var until = known ? "до " + Clock(next) + (next >= 48 ? " завтра" : "")
            : state != 0 ? "змін за графіком поки не видно" : schedule == null ? "" : "графіка на сьогодні немає";
        Write(g, until, Regular, 13, Dim, 84, 84);

        // відлік
        if (known)
        {
            int h = minutes / 60, m = minutes % 60;
            float x = 22;
            if (h > 0)
            {
                x += Write(g, h.ToString(), Light, 44, Fore, x, 106) + 4;
                x += Write(g, "год", Regular, 14, Dim, x, 137) + 10;
            }
            x += Write(g, m.ToString(), Light, 44, Fore, x, 106) + 4;
            Write(g, "хв", Regular, 14, Dim, x, 137);
            var what = all[next] == 2 ? "до вимкнення" : all[next] == 1 ? "до ввімкнення" : "до перемикання";
            Write(g, what, Regular, 12, Dim, W - 22, 124, 1);
            if (h > 0) Write(g, "(" + minutes + " хв)", Regular, 12, Faint, W - 22, 140, 1);
        }

        // сьогодні
        Write(g, "Сьогодні", Semi, 11.5f, Fore, 22, 170);
        Write(g, now.ToString("d MMMM", new CultureInfo("uk-UA")), Regular, 11.5f, Dim, W - 22, 170, 1);
        Bar(g, today, 192, 14, (float)(now.TimeOfDay.TotalMinutes / 1440));
        for (int h = 0; h <= 24; h += 6)
            Write(g, h.ToString("00"), Regular, 9.5f, Faint, 22 + (W - 44) * h / 24f, 210, h / 24f);

        // завтра
        bool published = Array.Exists(tomorrow, delegate(int s) { return s != 0; });
        Write(g, "Завтра", Semi, 11.5f, published ? Fore : Dim, 22, 228);
        if (!published) Write(g, "графік ще не опубліковано", Regular, 11.5f, Dim, W - 22, 228, 1);
        Bar(g, tomorrow, 249, 8, -1);

        var coming = Upcoming(all, slot);
        if (coming != "")
        {
            float used = Write(g, "Далі без світла", Regular, 11.5f, Dim, 22, 266) + 8;
            Write(g, coming, Semi, 11.5f, Fore, 22 + used, 266);
        }

        // аварійні відключення; місце під них є завжди, щоб розмір не стрибав
        var emergency = schedule == null ? "" : schedule.Emergency(now);
        if (emergency != "")
        {
            Fill(g, new RectangleF(14, 286, W - 28, 36), 10, Color.FromArgb(34, StateColors[3]));
            var lines = emergency.Split('\n');
            Write(g, lines[0], Semi, 11, Notice, 24, 290);
            Write(g, lines[1], Regular, 10.5f, Notice, 24, 305);
        }
        else Write(g, "Аварійних відключень не оголошено", Regular, 11, Faint, 22, 296);

        if (schedule != null)
        {
            bool old = stale || DateTime.Now - schedule.LoadedAt > TimeSpan.FromMinutes(30);
            var at = schedule.LoadedAt.ToString(schedule.LoadedAt.Date == DateTime.Now.Date ? "HH:mm" : "dd.MM HH:mm");
            Write(g, old ? "Немає зв’язку · дані за " + at : "Оновлено " + at, Regular, 9.5f, old ? Notice : Faint, W / 2, 324, 0.5f);
        }
    }

    // Тягнемо за будь-яке місце; хрестик ховає у трей.
    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        if (e.Button != MouseButtons.Left || Resting) return;
        float x = e.X / scale - M, y = e.Y / scale - M;
        if (x > W - 42 && x < W - 8 && y > 8 && y < 40)
        {
            if (peeking) Location = home;
            Settle();
            Tuck();
            if (!hinted) tray.ShowBalloonTip(5000, "Віджет у треї", "Наведіть на значок біля годинника, щоб глянути; клацніть, щоб закріпити. Якщо значок під стрілкою ^, перетягніть його на панель.", ToolTipIcon.Info);
            hinted = true;
            return;
        }
        // клацнули по тимчасовому вікну: закріплене повертаємо на місце, інше лишаємо тут
        if (peeking) { if (desk) { Pin(); return; } Settle(); }
        ReleaseCapture();
        SendMessage(Handle, 0xA1, (IntPtr)2, IntPtr.Zero);
        Save("X", Location.X.ToString());
        Save("Y", Location.Y.ToString());
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string name, string title);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out RECT rect);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr window, int which);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr window);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int size);

    // Гра чи відео на весь екран: напис не повинен лізти поверх.
    static bool Fullscreen()
    {
        var window = GetForegroundWindow();
        var name = new StringBuilder(64);
        RECT r;
        if (window == IntPtr.Zero || IsZoomed(window) || GetClassName(window, name, 64) == 0 || !GetWindowRect(window, out r)) return false;
        var kind = name.ToString();
        if (kind == "Progman" || kind == "WorkerW" || kind == "Shell_TrayWnd") return false;
        var screen = Screen.PrimaryScreen.Bounds;
        return r.Left <= screen.Left && r.Top <= screen.Top && r.Right >= screen.Right && r.Bottom >= screen.Bottom;
    }

    // Два рядки на панелі завдань ліворуч від значків, як годинник.
    class Strip : Form
    {
        readonly Widget widget;
        string drawn;
        int wide, downX, startShift;
        bool down, moved;
        public bool Made;
        int edge;
        DateTime looked;

        public Strip(Widget widget)
        {
            this.widget = widget;
            Text = "SvitloStrip";
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            Location = new Point(-4000, -4000);
        }

        protected override CreateParams CreateParams
        {
            get
            {
                var p = base.CreateParams;
                p.ExStyle |= 0x80000 | 0x80 | 0x8 | 0x08000000; // прозоре, не в Alt+Tab, поверх, без фокуса
                return p;
            }
        }

        protected override bool ShowWithoutActivation { get { return true; } }

        public void Follow()
        {
            var bar = FindWindow("Shell_TrayWnd", null);
            var notify = FindWindowEx(bar, IntPtr.Zero, "TrayNotifyWnd", null);
            RECT b, n;
            // збоку екрана двом рядкам немає місця
            if (notify == IntPtr.Zero || !GetWindowRect(bar, out b) || !GetWindowRect(notify, out n)
                || b.Right - b.Left < b.Bottom - b.Top || Fullscreen()) { Hide(); return; }

            bool light;
            using (var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"))
                light = key != null && Convert.ToInt32(key.GetValue("SystemUsesLightTheme", 0)) == 1;
            int height = b.Bottom - b.Top;
            int shift;
            int.TryParse(Setting("Shift", "0"), out shift);
            // не налазити на значки програм; якщо людина сама пересунула напис — не чіпати
            int room = shift > 0 ? int.MaxValue : n.Left - Edge(bar, b.Left, n.Left);
            string head = widget.head, tail = widget.tail;
            if (Measure(head, tail) > room)
            {
                head = widget.brief;
                tail = widget.briefTail;
                if (head == "" || Measure(head, tail) > room) { Hide(); return; }
            }
            wide = Measure(head, tail);
            Color color = widget.dot;
            var now = head + "|" + tail + "|" + color.ToArgb() + "|" + light + "|" + height;
            Bitmap picture = null;
            if (now != drawn || !IsHandleCreated) picture = Picture(head, tail, height, light);

            int x = Math.Max(b.Left, Math.Min(n.Left - wide - shift, n.Left - wide));
            if (!Visible) Show();
            Made = true;
            if (GetWindow(Handle, 4) != bar) // власник — панель: напис завжди над нею
            {
                if (IntPtr.Size == 8) SetLong64(Handle, -8, bar);
                else SetLong32(Handle, -8, bar.ToInt32());
            }
            SetWindowPos(Handle, (IntPtr)(-1), x, b.Top, wide, height, 0x10);
            UpdateBounds();
            if (picture == null) return;
            using (picture) Present(Handle, picture);
            drawn = now;
        }

        // Де закінчуються кнопки панелі завдань (перепитуємо раз на 3 с).
        int Edge(IntPtr bar, int left, int right)
        {
            if ((DateTime.UtcNow - looked).TotalSeconds < 3) return edge;
            looked = DateTime.UtcNow;
            try
            {
                int found = left;
                var buttons = AutomationElement.FromHandle(bar).FindAll(TreeScope.Descendants,
                    new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button));
                foreach (AutomationElement button in buttons)
                {
                    var r = button.Current.BoundingRectangle;
                    if (!r.IsEmpty && r.Left < right && r.Right <= right + 2) found = Math.Max(found, (int)r.Right);
                }
                edge = found;
            }
            catch (Exception) { } // панель саме перебудовується — лишаємо попереднє
            return edge;
        }

        int Measure(string head, string tail)
        {
            float s = widget.scale;
            using (var big = new Font(Semi, 12 * s, FontStyle.Regular, GraphicsUnit.Pixel))
            using (var small = new Font(Regular, 12 * s, FontStyle.Regular, GraphicsUnit.Pixel))
            using (var probe = Graphics.FromHwnd(IntPtr.Zero))
                return (int)Math.Ceiling(Math.Max(probe.MeasureString(head, big).Width, probe.MeasureString(tail, small).Width) + 18 * s);
        }

        Bitmap Picture(string head, string tail, int height, bool light)
        {
            float s = widget.scale;
            var fore = light ? Color.FromArgb(26, 26, 26) : Color.White;
            using (var big = new Font(Semi, 12 * s, FontStyle.Regular, GraphicsUnit.Pixel))
            using (var small = new Font(Regular, 12 * s, FontStyle.Regular, GraphicsUnit.Pixel))
            {
                var bitmap = new Bitmap(wide, height, PixelFormat.Format32bppPArgb);
                using (var g = Graphics.FromImage(bitmap))
                {
                    g.Clear(Color.FromArgb(1, 0, 0, 0)); // майже прозоре, але клацається
                    g.SmoothingMode = SmoothingMode.AntiAlias;
                    g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
                    using (var brush = new SolidBrush(widget.dot)) g.FillEllipse(brush, 3 * s, height / 2f - 4 * s, 8 * s, 8 * s);
                    using (var brush = new SolidBrush(fore))
                    {
                        g.DrawString(head, big, brush, 15 * s, height / 2f - 16 * s);
                        g.DrawString(tail, small, brush, 15 * s, height / 2f);
                    }
                }
                return bitmap;
            }
        }

        // Клац — віджет; потягнути вбік — переставити, якщо напис комусь заважає.
        protected override void OnMouseDown(MouseEventArgs e)
        {
            if (e.Button != MouseButtons.Left) return;
            down = true;
            moved = false;
            downX = Cursor.Position.X;
            int.TryParse(Setting("Shift", "0"), out startShift);
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            if (!down) { widget.Hovered(); return; }
            int by = downX - Cursor.Position.X;
            if (!moved && Math.Abs(by) < 5) return;
            moved = true;
            Save("Shift", Math.Max(0, startShift + by).ToString());
            Follow();
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            if (e.Button == MouseButtons.Right)
            {
                SetForegroundWindow(Handle);
                widget.ContextMenuStrip.Show(Cursor.Position);
                return;
            }
            if (down && !moved) widget.Toggle();
            down = false;
        }
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        // Alt+F4 лише ховає; вимкнення Windows і «Вийти» закривають по-справжньому
        if (e.CloseReason == CloseReason.UserClosing && !quitting) { e.Cancel = true; Tuck(); return; }
        tray.Visible = false;
        base.OnFormClosing(e);
    }
}
