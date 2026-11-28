// Regression tests for numeric decoding. Run: npx tsx src/protocol/parser.test.ts
import assert from 'node:assert/strict';
import { AvlDataReader } from './packetParser.ts';

const reader = (bytes: number[]) => new AvlDataReader(new Uint8Array(bytes));

assert.equal(reader([0xff, 0xff, 0xff, 0xff]).readUInt32(), 4294967295, 'UInt32 max must stay unsigned');
assert.equal(reader([0x80, 0x00, 0x00, 0x00]).readUInt32(), 2147483648, 'UInt32 high bit must stay unsigned');
assert.equal(reader([0x00, 0x00, 0x01, 0x00]).readUInt32(), 256);
assert.equal(reader([0xff, 0xff, 0xff, 0xff]).readInt32(), -1, 'Int32 must sign-extend');
assert.equal(reader([0x13, 0x8b, 0x9b, 0x40]).readInt32() / 1e7, 32.7916352, 'latitude decoding');
console.log('✓ 32-bit IO values decode as unsigned and coordinates as signed');
