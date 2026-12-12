import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { MOBILE_NETWORKS, mobilePrefixMessage, mobilePrefixProblem, networkOfPrefix } from './mobilePrefixes.js';

const SERVER_LIST = fileURLToPath(
  new URL('../../../backend/src/main/resources/sierra-leone-mobile-prefixes.txt', import.meta.url),
);

/** The server file read as the server reads it: "Network: 0xx 0xx" lines, # notes and blank lines skipped. */
function readServerList() {
  return readFileSync(SERVER_LIST, 'utf8').split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => {
      const colon = line.indexOf(':');
      return { network: line.slice(0, colon).trim(), prefixes: line.slice(colon + 1).trim().split(/\s+/) };
    });
}

test('the browser list is the server file, network for network and prefix for prefix', { skip: !existsSync(SERVER_LIST) }, () => {
  assert.deepEqual(MOBILE_NETWORKS, readServerList());
});

test('the project owner\'s sixteen prefixes name their network', () => {
  const expected = {
    '072': 'Orange', '073': 'Orange', '074': 'Orange', '075': 'Orange', '076': 'Orange', '078': 'Orange', '079': 'Orange',
    '030': 'Africell', '033': 'Africell', '077': 'Africell', '088': 'Africell', '090': 'Africell', '099': 'Africell',
    '031': 'Qcell', '032': 'Qcell', '034': 'Qcell',
  };
  for (const [prefix, network] of Object.entries(expected)) assert.equal(networkOfPrefix(prefix), network, prefix);
  assert.equal(MOBILE_NETWORKS.flatMap(({ prefixes }) => prefixes).length, 16);
});

// The same cases as the server's MobilePrefixesTest.
test('a stored number with a listed prefix has no problem; an unlisted one gets the sentence naming it', () => {
  for (const phone of ['+23276900005', '+23272000001', '+23279123456', '+23230123456', '+23277123456', '+23288123456',
    '+23290123456', '+23299123456', '+23231123456', '+23234123456']) {
    assert.equal(mobilePrefixProblem(phone), null, phone);
  }
  for (const [phone, prefix] of [['+23271123456', '071'], ['+23222123456', '022'], ['+23280123456', '080'],
    ['+23200123456', '000'], ['+23235123456', '035']]) {
    assert.equal(mobilePrefixProblem(phone),
      `Check the number: no Sierra Leone mobile network (Orange, Africell or Qcell) uses numbers starting ${prefix}.`);
  }
  assert.equal(mobilePrefixMessage('071'), mobilePrefixProblem('+23271123456'));
});
