using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;

namespace FlowLedger {
    internal static class Offline {
        const string Root = "FlowLedger/";
        const string App = Root + "app/";
        const int MiB = 1024 * 1024;

        // archive.py emits a plain, single-volume ZIP with no comment. Check the
        // directory bounds before ZipArchive materializes untrusted entry metadata.
        static int CheckDirectory(Stream file) {
            Updates.Require(file.Length >= 22 && file.Length <= 160L * MiB);
            file.Seek(-22, SeekOrigin.End);
            using (var reader = new BinaryReader(file, System.Text.Encoding.UTF8, true)) {
                Updates.Require(reader.ReadUInt32() == 0x06054b50U && reader.ReadUInt32() == 0);
                int count = reader.ReadUInt16();
                Updates.Require(count >= 4 && count <= 133 && reader.ReadUInt16() == count);
                long size = reader.ReadUInt32();
                long start = reader.ReadUInt32();
                Updates.Require(size <= 128 * 1024 && start + size == file.Length - 22 &&
                                reader.ReadUInt16() == 0);
                file.Position = 0;
                return count;
            }
        }

        // Read exactly the declared length, with an independent upper bound and
        // an end-of-stream check. Never extract an archive path to the filesystem.
        static byte[] Read(ZipArchiveEntry entry, int limit) {
            Updates.Require(entry.Length > 0 && entry.Length <= limit &&
                            entry.CompressedLength <= limit + 65536L);
            var bytes = new byte[(int)entry.Length];
            using (var stream = entry.Open()) {
                for (int offset = 0; offset < bytes.Length;) {
                    int n = stream.Read(bytes, offset, bytes.Length - offset);
                    Updates.Require(n > 0);
                    offset += n;
                }
                Updates.Require(stream.ReadByte() == -1);
            }
            return bytes;
        }

        static byte[] Encode(ZipArchiveEntry entry, Part part) {
            byte[] raw = Read(entry, part.bytes);
            Updates.Require(raw.Length == part.bytes && Updates.Hash(raw) == part.sha256);
            using (var buffer = new MemoryStream()) {
                using (var gzip = new GZipStream(buffer, CompressionLevel.Fastest, true))
                    gzip.Write(raw, 0, raw.Length);
                return buffer.ToArray();
            }
        }

        internal static string Apply(Build current, string versions, string zipPath) {
            using (var file = new FileStream(zipPath, FileMode.Open, FileAccess.Read, FileShare.Read)) {
                int count = CheckDirectory(file);
                using (var archive = new ZipArchive(file, ZipArchiveMode.Read)) {
                    Updates.Require(archive.Entries.Count == count);
                    var entries = new Dictionary<string, ZipArchiveEntry>(StringComparer.Ordinal);
                    var unique = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                    long packed = 0;
                    foreach (var entry in archive.Entries) {
                        Updates.Require(unique.Add(entry.FullName) &&
                                        entry.CompressedLength >= 0 &&
                                        entry.CompressedLength <= 34L * MiB);
                        packed += entry.CompressedLength;
                        Updates.Require(packed <= file.Length);
                        entries.Add(entry.FullName, entry);
                    }
                    const string indexName = App + Updates.Index;
                    const string sigName = App + Updates.Signature;
                    Updates.Require(entries.ContainsKey(indexName) && entries.ContainsKey(sigName));
                    byte[] index = Read(entries[indexName], 128 * 1024);
                    byte[] signature = Read(entries[sigName], 384);
                    var manifest = Updates.Verify(index, signature);
                    Updates.Require(new Version(manifest.version) > current.Number);

                    // Reject all paths except these literal wrapper names and signed
                    // component names. The outer launcher is never opened or started.
                    var allowed = new HashSet<string>(StringComparer.Ordinal) {
                        indexName, sigName, Root + "README.txt", Root + "FlowLedger.exe",
                        Root + "FlowLedger.exe.config"
                    };
                    var parts = new Dictionary<string, Part>(StringComparer.Ordinal);
                    foreach (var part in manifest.files) {
                        string name = App + part.file;
                        Updates.Require(allowed.Add(name) && entries.ContainsKey(name));
                        Updates.Require(entries[name].Length == part.bytes &&
                                        entries[name].CompressedLength <= part.bytes + 65536L);
                        parts["part-" + part.sha256 + ".gz"] = part;
                    }
                    foreach (string name in entries.Keys)
                        Updates.Require(allowed.Contains(name));

                    int changed = Updates.Stage(current, versions, index, signature, key => {
                        Part part = parts[key];
                        return Encode(entries[App + part.file], part);
                    });
                    return "离线更新已验证 v" + manifest.version + "，替换 " + changed + " 个变更文件。下次启动生效。";
                }
            }
        }
    }
}
