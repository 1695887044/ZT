namespace RgvCollector.Protocols;

public static class Crc16
{
    public static int? Compute(string? algo, ReadOnlySpan<byte> data)
    {
        switch ((algo ?? "").ToLowerInvariant())
        {
            case "modbus":
            {
                int c = 0xFFFF;
                foreach (var b in data)
                {
                    c ^= b;
                    for (int k = 0; k < 8; k++) c = (c & 1) != 0 ? (c >> 1) ^ 0xA001 : c >> 1;
                }
                return c & 0xFFFF;
            }
            case "ccitt":
            {
                int c = 0xFFFF;
                foreach (var b in data)
                {
                    c ^= b << 8;
                    for (int k = 0; k < 8; k++) c = (c & 0x8000) != 0 ? ((c << 1) ^ 0x1021) & 0xFFFF : (c << 1) & 0xFFFF;
                }
                return c & 0xFFFF;
            }
            case "xmodem":
            {
                int c = 0;
                foreach (var b in data)
                {
                    c ^= b << 8;
                    for (int k = 0; k < 8; k++) c = (c & 0x8000) != 0 ? ((c << 1) ^ 0x1021) & 0xFFFF : (c << 1) & 0xFFFF;
                }
                return c & 0xFFFF;
            }
            default:
                return null;
        }
    }
}
