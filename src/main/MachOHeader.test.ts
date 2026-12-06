import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  parseMachOArchsFromBuffer,
  parseMacosProductVersionPlist,
  readMachOArchsFromFile
} from './MachOHeader'

const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

function makeThinMachO64LE(cpuType: number, cpuSubtype = 0): Buffer {
  const buf = Buffer.alloc(32)
  // MH_CIGAM_64 written in big-endian byte order -> 0xCF 0xFA 0xED 0xFE on disk
  buf.writeUInt32BE(0xcffaedfe, 0)
  buf.writeUInt32LE(cpuType, 4)
  buf.writeUInt32LE(cpuSubtype, 8)
  return buf
}

function makeFatMachO(slices: Array<{ cpuType: number; cpuSubtype?: number }>): Buffer {
  const buf = Buffer.alloc(8 + slices.length * 20)
  buf.writeUInt32BE(0xcafebabe, 0)
  buf.writeUInt32BE(slices.length, 4)
  slices.forEach((slice, index) => {
    const offset = 8 + index * 20
    buf.writeUInt32BE(slice.cpuType, offset)
    buf.writeUInt32BE(slice.cpuSubtype ?? 0, offset + 4)
  })
  return buf
}

describe('MachOHeader', () => {
  it('parses single-slice arm64 and x86_64 64-bit little-endian Mach-O headers', () => {
    expect(parseMachOArchsFromBuffer(makeThinMachO64LE(0x0100000c, 0))).toEqual(['arm64'])
    expect(parseMachOArchsFromBuffer(makeThinMachO64LE(0x0100000c, 2))).toEqual(['arm64e'])
    expect(parseMachOArchsFromBuffer(makeThinMachO64LE(0x01000007, 3))).toEqual(['x86_64'])
    expect(parseMachOArchsFromBuffer(makeThinMachO64LE(0x01000007, 8))).toEqual(['x86_64h'])
  })

  it('parses universal FAT headers with both x86_64 and arm64 slices', () => {
    const fat = makeFatMachO([
      { cpuType: 0x01000007, cpuSubtype: 3 },
      { cpuType: 0x0100000c, cpuSubtype: 0 }
    ])
    expect(parseMachOArchsFromBuffer(fat)).toEqual(['x86_64', 'arm64'])
  })

  it('returns undefined for Java class files, truncated buffers, and unknown CPU types', () => {
    // Java class file: 0xCAFEBABE followed by minor=0, major=65 (not a valid FAT slice count/entries)
    const javaClass = Buffer.alloc(16)
    javaClass.writeUInt32BE(0xcafebabe, 0)
    javaClass.writeUInt32BE(0x00000041, 4)
    expect(parseMachOArchsFromBuffer(javaClass)).toBeUndefined()
    expect(parseMachOArchsFromBuffer(Buffer.alloc(4))).toBeUndefined()
    expect(parseMachOArchsFromBuffer(makeThinMachO64LE(0xdeadbeef))).toBeUndefined()
  })

  it('reads Mach-O headers directly from a file on disk', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'macho-header-test-'))
    tempDirs.push(dir)
    const binPath = path.join(dir, 'sample-bin')
    writeFileSync(binPath, makeThinMachO64LE(0x0100000c, 0))
    expect(readMachOArchsFromFile(binPath)).toEqual(['arm64'])
    expect(readMachOArchsFromFile(path.join(dir, 'missing'))).toBeUndefined()
  })

  it('extracts macOS ProductVersion from SystemVersion.plist XML', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>ProductBuildVersion</key>
  <string>25A353</string>
  <key>ProductVersion</key>
  <string>26.0</string>
</dict>
</plist>`
    expect(parseMacosProductVersionPlist(xml)).toBe('26.0')
    expect(parseMacosProductVersionPlist('<plist></plist>')).toBeUndefined()
    expect(
      parseMacosProductVersionPlist('<key>ProductVersion</key><string>15.2-beta</string>')
    ).toBeUndefined()
  })
})
