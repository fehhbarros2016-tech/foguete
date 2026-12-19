// FogueteHw — ponte de sensores (LibreHardwareMonitor + PawnIO).
// Protocolo (stdin, uma linha por comando):
//   rate <ms>            -> intervalo de leitura (0 = pausado)
//   fan <id> <pct>       -> fixa fan (0-100)
//   auto <id>            -> devolve fan pro controle da BIOS/placa
//   quit
// Saída (stdout): uma linha JSON por leitura.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Threading;
using LibreHardwareMonitor.Hardware;

class Program
{
    static readonly object L = new object();
    static int rate = 1000;
    static Computer pc;
    static readonly Dictionary<string, ISensor> controls = new Dictionary<string, ISensor>();

    static void Main()
    {
        Console.OutputEncoding = Encoding.UTF8;
        pc = new Computer
        {
            IsCpuEnabled = true, IsGpuEnabled = true, IsMemoryEnabled = true,
            IsMotherboardEnabled = true, IsControllerEnabled = true, IsStorageEnabled = true,
            IsNetworkEnabled = false, IsPsuEnabled = false, IsBatteryEnabled = false
        };
        try { pc.Open(); } catch (Exception e) { Err("open", e); }

        var reader = new Thread(ReadCommands) { IsBackground = true };
        reader.Start();

        while (true)
        {
            int r; lock (L) r = rate;
            if (r <= 0) { Thread.Sleep(250); continue; }
            try { Console.WriteLine(Snapshot()); Console.Out.Flush(); }
            catch (Exception e) { Err("poll", e); }
            Thread.Sleep(r);
        }
    }

    static void ReadCommands()
    {
        string line;
        while ((line = Console.ReadLine()) != null)
        {
            var p = line.Trim().Split(' ');
            try
            {
                switch (p[0])
                {
                    case "rate": lock (L) rate = int.Parse(p[1]); break;
                    case "fan":
                        lock (L)
                            if (controls.TryGetValue(p[1], out var s) && s.Control != null)
                                s.Control.SetSoftware(Math.Max(0, Math.Min(100, float.Parse(p[2], CultureInfo.InvariantCulture))));
                        break;
                    case "auto":
                        lock (L)
                            if (controls.TryGetValue(p[1], out var a) && a.Control != null) a.Control.SetDefault();
                        break;
                    case "quit":
                        lock (L) foreach (var c in controls.Values) try { c.Control?.SetDefault(); } catch { }
                        pc.Close(); Environment.Exit(0); break;
                }
            }
            catch (Exception e) { Err("cmd", e); }
        }
        // stdin fechou: app principal morreu. Devolve fans pra placa e sai.
        lock (L) foreach (var c in controls.Values) try { c.Control?.SetDefault(); } catch { }
        Environment.Exit(0);
    }

    static string Snapshot()
    {
        var sb = new StringBuilder("{\"hw\":[");
        bool first = true;
        lock (L)
        {
            foreach (var h in pc.Hardware) Walk(h, sb, ref first);
        }
        sb.Append("]}");
        return sb.ToString();
    }

    static void Walk(IHardware h, StringBuilder sb, ref bool first)
    {
        h.Update();
        if (!first) sb.Append(','); first = false;
        sb.Append("{\"name\":").Append(Q(h.Name)).Append(",\"type\":").Append(Q(h.HardwareType.ToString())).Append(",\"s\":[");
        bool f2 = true;
        foreach (var s in h.Sensors)
        {
            if (s.Value == null) continue;
            if (!f2) sb.Append(','); f2 = false;
            string id = s.Identifier.ToString();
            if (s.SensorType == SensorType.Control) controls[id] = s;
            sb.Append("{\"id\":").Append(Q(id))
              .Append(",\"n\":").Append(Q(s.Name))
              .Append(",\"t\":").Append(Q(s.SensorType.ToString()))
              .Append(",\"v\":").Append(((float)s.Value).ToString("0.##", CultureInfo.InvariantCulture)).Append('}');
        }
        sb.Append("]}");
        foreach (var sub in h.SubHardware) Walk(sub, sb, ref first);
    }

    static string Q(string s) => "\"" + (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"";
    static void Err(string w, Exception e) { try { Console.Error.WriteLine(w + ": " + e.Message); } catch { } }
}
