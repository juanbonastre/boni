/**
 * Builds an old binary .xls for the tests (BIFF8 records inside an OLE2 file, [MS-XLS] and [MS-CFB]), so what a forged
 * one does to its reader can be tried (task 165: until then no test had a way to make one). Invented data only.
 */

const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
const u32 = (n: number) => [...u16(n & 0xffff), ...u16(Math.floor(n / 0x10000) & 0xffff)];

/** One BIFF record: its type, its length and its data. */
export const record = (type: number, data: readonly number[] | Uint8Array): Uint8Array =>
  Uint8Array.from([...u16(type), ...u16(data.length), ...data]);

/** A text as a BIFF8 string of one byte a character: `length` says another length than it has. */
export const xlString = (s: string, length = s.length): number[] => [
  ...u16(length),
  0,
  ...Buffer.from(s, "latin1"),
];

export const BOF = record(0x0809, [0, 6, 5, 0]);
/** The workbook's texts; `count` says another number than there are. */
export const sst = (texts: readonly string[], count = texts.length): Uint8Array =>
  record(0x00fc, [...u32(count), ...u32(count), ...texts.flatMap((t) => xlString(t))]);
export const labelCell = (row: number, col: number, index: number): Uint8Array =>
  record(0x00fd, [...u16(row), ...u16(col), 0, 0, ...u32(index)]);
export const numberCell = (row: number, col: number, value: number): Uint8Array =>
  record(0x0203, [
    ...u16(row),
    ...u16(col),
    0,
    0,
    ...new Uint8Array(new Float64Array([value]).buffer),
  ]);

const SECTOR = 512;
const FREE = 0xffffffff;
const END = 0xfffffffe;
const FAT = 0xfffffffd;

/** A directory entry of 128 bytes; `nameLength` says another length than its name has. */
function entry(name: string, type: number, start: number, size: number, nameLength?: number) {
  const b = Buffer.alloc(128);
  b.write(name, 0, "utf16le");
  b.writeUInt16LE(nameLength ?? (name.length + 1) * 2, 0x40);
  b[0x42] = type;
  b.writeUInt32LE(start, 0x74);
  b.writeUInt32LE(size, 0x78);
  return b;
}

/** The OLE2 file that holds `workbook` as its «Workbook» stream; `o` forges what its header and directory say. */
export function xls(
  workbook: readonly Uint8Array[],
  o: { sectorShift?: number; entries?: number; nameLength?: number } = {},
): Uint8Array {
  const stream = Buffer.concat(workbook);
  // A stream under 4,096 bytes would live in the small sectors: padded with empty records' zeros instead.
  const body = Buffer.concat([stream, Buffer.alloc(Math.max(0, 4096 - stream.length))]);
  const bodySectors = Math.ceil(body.length / SECTOR);
  const entries = [
    ...Array.from({ length: o.entries ?? 0 }, () => entry("x", 1, 0, 0, o.nameLength)),
    entry("Root Entry", 5, END, 0),
    entry("Workbook", 2, 0, body.length),
  ];
  const dir = Buffer.concat(entries);
  const dirSectors = Math.ceil(dir.length / SECTOR);
  let fatSectors = 1;
  while (fatSectors * 128 < bodySectors + dirSectors + fatSectors) fatSectors++;
  const fat = Buffer.alloc(fatSectors * SECTOR, 0xff);
  const chain = (from: number, n: number) => {
    for (let i = 0; i < n; i++) fat.writeUInt32LE(i === n - 1 ? END : from + i + 1, (from + i) * 4);
  };
  chain(0, bodySectors);
  chain(bodySectors, dirSectors);
  const fatAt = bodySectors + dirSectors;
  for (let i = 0; i < fatSectors; i++) fat.writeUInt32LE(FAT, (fatAt + i) * 4);
  if (fatSectors > 109) throw new Error("too big for this builder");
  const head = Buffer.alloc(SECTOR);
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(head);
  head.writeUInt16LE(o.sectorShift ?? 9, 0x1e);
  head.writeUInt16LE(6, 0x20);
  head.writeUInt32LE(fatSectors, 0x2c);
  head.writeUInt32LE(bodySectors, 0x30);
  head.writeUInt32LE(4096, 0x38);
  head.writeUInt32LE(END, 0x3c);
  head.writeUInt32LE(END, 0x44);
  for (let i = 0; i < 109; i++) head.writeUInt32LE(i < fatSectors ? fatAt + i : FREE, 0x4c + i * 4);
  const pad = (b: Buffer, n: number) => Buffer.concat([b, Buffer.alloc(n * SECTOR - b.length)]);
  return new Uint8Array(Buffer.concat([head, pad(body, bodySectors), pad(dir, dirSectors), fat]));
}
