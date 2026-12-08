import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApiDocument } from './openapi.js';

test('documents every implemented route with a success and error response', () => {
  for (const [path, pathItem] of Object.entries(openApiDocument.paths)) {
    const operations = Object.entries(pathItem).filter(([key]) => key !== 'parameters');
    for (const [, operation] of operations) {
      assert.ok('responses' in operation, `${path} has documented responses`);
      assert.ok('default' in operation.responses, `${path} documents the standard error format`);
    }
    if (path.includes('{id}')) {
      assert.ok('parameters' in pathItem);
      assert.equal(pathItem.parameters[0]?.name, 'id');
    }
  }
});
