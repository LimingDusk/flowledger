using System;
using System.IO;

namespace FlowLedger {
    internal static class Locations {
        static string Local { get { return Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData); } }
        internal static string Install { get { return Path.Combine(Local, "Programs", "FlowLedger"); } }
        internal static string Storage(string home) { return Storage(Local, home); }
        internal static string Storage(string local, string home) {
            string target = Path.Combine(local, "Programs", "FlowLedger");
            string root = Path.Combine(local, "FlowLedger");
            string path = Path.GetFullPath(home).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            return string.Equals(path, target, StringComparison.OrdinalIgnoreCase)
                ? Path.Combine(root, "Installed") : root;
        }
    }
}
