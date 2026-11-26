import { readFile, writeFile } from 'node:fs/promises';

export const machines = { x64: 0x8664, arm64: 0xaa64 };

export async function installWindowsIcon(executable, image, iconOutput, architecture) {
  const [pe, png] = await Promise.all([readFile(executable), readFile(image)]);
  if (png.toString('hex', 0, 8) !== '89504e470d0a1a0a') throw new Error('Expected a PNG application icon.');
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  if (width < 1 || width > 256 || height < 1 || height > 256) {
    throw new Error('Windows application icon must fit within 256×256 pixels.');
  }

  const word = (offset) => pe.readUInt16LE(offset);
  const dword = (offset) => pe.readUInt32LE(offset);
  const header = dword(0x3c);
  const optional = header + 24;
  if (pe.toString('ascii', 0, 2) !== 'MZ' || dword(header) !== 0x4550 ||
      word(header + 4) !== machines[architecture] || word(optional) !== 0x20b) {
    throw new Error(`Expected a Windows ${architecture} PE32+ executable.`);
  }

  const dataDirectories = optional + 112;
  const sections = optional + word(header + 20);
  function address(rva) {
    for (let index = 0; index < word(header + 6); index++) {
      const section = sections + index * 40;
      const base = dword(section + 12);
      const size = dword(section + 16);
      if (rva >= base && rva < base + size) return dword(section + 20) + rva - base;
    }
    throw new Error('The executable has an invalid resource address.');
  }

  const resources = address(dword(dataDirectories + 16));
  const flag = 0x80000000;
  function entries(directory) {
    if ((directory >>> 31) !== 1) throw new Error('Expected a PE resource directory.');
    const start = resources + (directory & 0x7fffffff);
    const result = new Map();
    const count = word(start + 12) + word(start + 14);
    for (let index = 0; index < count; index++) {
      const offset = start + 16 + index * 8;
      const id = dword(offset);
      if (id < flag) result.set(id, dword(offset + 4));
    }
    return result;
  }

  function resource(directory) {
    const leaves = [...entries(directory).values()];
    if (leaves.length !== 1 || leaves[0] >= flag) throw new Error('Expected a single-language icon resource.');
    const entry = resources + leaves[0];
    return { entry, offset: address(dword(entry)), size: dword(entry + 4) };
  }

  const types = entries(flag);
  const icons = [...entries(types.get(3)).entries()].map(([id, pointer]) => ({ id, ...resource(pointer) }));
  const groups = [...entries(types.get(14)).values()];
  if (groups.length !== 1) throw new Error('Expected one executable icon group.');
  const group = resource(groups[0]);
  const icon = icons.filter(({ size }) => size >= png.length).sort((left, right) => right.size - left.size)[0];
  if (!icon || group.size < 20) throw new Error('The Electron resource allocation cannot hold the Web icon.');

  // Reuse Electron's allocated icon resource without relocating the executable's PE sections.
  const ico = Buffer.alloc(22 + png.length);
  ico.writeUInt16LE(1, 2);
  ico.writeUInt16LE(1, 4);
  ico[6] = width % 256;
  ico[7] = height % 256;
  ico.writeUInt16LE(1, 10);
  ico.writeUInt16LE(32, 12);
  ico.writeUInt32LE(png.length, 14);
  ico.writeUInt32LE(22, 18);
  png.copy(ico, 22);
  png.copy(pe, icon.offset);
  pe.writeUInt32LE(png.length, icon.entry + 4);
  ico.copy(pe, group.offset, 0, 18);
  pe.writeUInt16LE(icon.id, group.offset + 18);
  pe.writeUInt32LE(20, group.entry + 4);

  // Resource editing changes the executable bytes. Any release signature must be applied afterward.
  pe.fill(0, dataDirectories + 32, dataDirectories + 40);
  pe.writeUInt32LE(0, optional + 64);
  await Promise.all([writeFile(executable, pe), writeFile(iconOutput, ico)]);
}
