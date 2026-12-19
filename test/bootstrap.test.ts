import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { App } from '../src/app.ts';
import type { Context } from '../config/context.ts';

test('unimplemented gateway returns an explicit status', async () => {
  const response = await new App().handle({} as Context);
  assert.equal(response.status, 501);
});
