import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canMove,validLocation,money,csvCell} from '../lib/domain.mjs';
test('custody state machine',()=>{assert.equal(canMove('warehouse','created','received'),true);assert.equal(canMove('driver','created','delivered'),false);assert.equal(canMove('admin','delivered','assigned'),false);assert.equal(canMove('driver','out_for_delivery','delivered'),true);assert.equal(canMove('merchant','received','cancelled'),false)});
test('coordinates and money',()=>{assert.equal(validLocation(32.88,13.19),true);assert.equal(validLocation(91,0),false);assert.equal(validLocation(null,0),false);assert.equal(money(1.234),1234);assert.throws(()=>money(-1));assert.throws(()=>money('1'))});
test('CSV injection',()=>{assert.equal(csvCell('=1+1'),'"\'=1+1"');assert.equal(csvCell('a"b'),'"a""b"')});
