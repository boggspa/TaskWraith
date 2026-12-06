import { closeSync, openSync, readSync } from 'fs'

const MH_MAGIC = 0xfeedface
const MH_CIGAM = 0xcefaedfe
const MH_MAGIC_64 = 0xfeedfacf
const MH_CIGAM_64 = 0xcffaedfe
const FAT_MAGIC = 0xcafebabe
const FAT_MAGIC_64 = 0xcafebabf

const CPU_TYPE_X86 = 7
const CPU_TYPE_X86_64 = 0x01000007
const CPU_TYPE_ARM64 = 0x0100000c
const CPU_SUBTYPE_MASK = 0x00ffffff
const CPU_SUBTYPE_ARM64E = 2
const CPU_SUBTYPE_X86_64_H = 8

const MAX_FAT_ARCH_COUNT = 16
const HEADER_READ_BYTES = 4096

function archNameForCpu(cpuType: number, cpuSubtype: number): string | undefined {
  const subtype = cpuSubtype & CPU_SUBTYPE_MASK
  if (cpuType === CPU_TYPE_ARM64) {
    if (subtype === 0) return 'arm64'
    if (subtype === CPU_SUBTYPE_ARM64E) return 'arm64e'
    return undefined
  }
  if (cpuType === CPU_TYPE_X86_64) {
    if (subtype === CPU_SUBTYPE_X86_64_H) return 'x86_64h'
    return 'x86_64'
  }
  if (cpuType === CPU_TYPE_X86) {
    return 'i386'
  }
  return undefined
}

/**
 * Parse CPU slice names from a Mach-O or Universal FAT header buffer without
 * spawning `/usr/bin/lipo`. Returns `undefined` for non-Mach-O buffers,
 * truncated headers, or unrecognized CPU types so callers can fall back cleanly.
 */
export function parseMachOArchsFromBuffer(buffer: Uint8Array): string[] | undefined {
  if (buffer.byteLength < 12) return undefined
  const view = Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength)
  const magic = view.readUInt32BE(0)

  if (magic === MH_CIGAM || magic === MH_CIGAM_64) {
    const arch = archNameForCpu(view.readUInt32LE(4), view.readUInt32LE(8))
    return arch ? [arch] : undefined
  }
  if (magic === MH_MAGIC || magic === MH_MAGIC_64) {
    const arch = archNameForCpu(view.readUInt32BE(4), view.readUInt32BE(8))
    return arch ? [arch] : undefined
  }
  if (magic === FAT_MAGIC || magic === FAT_MAGIC_64) {
    const archCount = view.readUInt32BE(4)
    if (archCount < 1 || archCount > MAX_FAT_ARCH_COUNT) return undefined
    const entrySize = magic === FAT_MAGIC_64 ? 32 : 20
    if (8 + archCount * entrySize > view.byteLength) return undefined
    const archs: string[] = []
    for (let i = 0; i < archCount; i += 1) {
      const offset = 8 + i * entrySize
      const arch = archNameForCpu(view.readUInt32BE(offset), view.readUInt32BE(offset + 4))
      if (!arch) return undefined
      if (!archs.includes(arch)) archs.push(arch)
    }
    return archs.length > 0 ? archs : undefined
  }
  return undefined
}

/**
 * Read the leading Mach-O / FAT header bytes from disk and decode slices.
 * Returns `undefined` on any I/O error or unrecognized header format.
 */
export function readMachOArchsFromFile(filePath: string): string[] | undefined {
  let fd: number | null = null
  try {
    fd = openSync(filePath, 'r')
    const buffer = Buffer.allocUnsafe(HEADER_READ_BYTES)
    const bytesRead = readSync(fd, buffer, 0, HEADER_READ_BYTES, 0)
    if (bytesRead < 12) return undefined
    return parseMachOArchsFromBuffer(buffer.subarray(0, bytesRead))
  } catch {
    return undefined
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd)
      } catch {
        // best-effort close
      }
    }
  }
}

/**
 * Extract macOS `ProductVersion` from an XML SystemVersion.plist payload.
 * Returns `undefined` if absent or malformed so callers can fall back to `sw_vers`.
 */
export function parseMacosProductVersionPlist(plistXml: string): string | undefined {
  const match = plistXml.match(
    /<key>\s*ProductVersion\s*<\/key>\s*<string>\s*(\d+(?:\.\d+)*)\s*<\/string>/
  )
  return match?.[1] || undefined
}
