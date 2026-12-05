import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

export const contract = parse(readFileSync(new URL('../docs/mobile/openapi.yaml', import.meta.url), 'utf8'));
const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false, strictTypes: false, allowUnionTypes: true });
addFormats(ajv);
ajv.addKeyword({ keyword: "components", schemaType: "object", valid: true });
ajv.addFormat("binary", true);
ajv.addFormat("password", true);
const validators = new Map();
function validator(schema) {
  if (!validators.has(schema)) validators.set(schema, ajv.compile({ ...schema, components: contract.components }));
  return validators.get(schema);
}
for (const name of Object.keys(contract.components.schemas)) validator({ $ref: `#/components/schemas/${name}` });
const operations = new Map();
const methods = ['get', 'post', 'put', 'patch', 'delete', 'head'];
for (const [path, item] of Object.entries(contract.paths)) {
  for (const method of methods) {
    const operation = item[method];
    if (!operation) continue;
    assert.ok(operation.operationId, `${method} ${path} needs an operationId`);
    assert.ok(!operations.has(operation.operationId), `Duplicate operationId ${operation.operationId}`);
    operations.set(operation.operationId, operation);
    const parameters = [...(item.parameters ?? []), ...(operation.parameters ?? [])];
    for (const match of path.matchAll(/\{([^}]+)\}/g)) assert.ok(parameters.some(p => p.in === 'path' && p.name === match[1] && p.required), `Missing required path parameter ${path}`);
    for (const response of Object.values(operation.responses)) {
      for (const key of Object.keys(response)) assert.ok(['$ref', 'description', 'headers', 'content', 'links'].includes(key) || key.startsWith('x-'), `Unknown response field ${key}`);
      const schema = response.content?.['application/json']?.schema;
      if (schema) validator(schema);
    }
    const input = operation.requestBody?.content?.['application/json']?.schema;
    if (input) validator(input);
  }
}

/** Assert actual HTTP JSON bodies against the public versioned contract. */
export function assertMobileResponse(url, method, response) {
  const pathname = new URL(url, 'http://fixture').pathname;
  const match = Object.entries(contract.paths).find(([path]) => new RegExp('^' + path.replace(/\{[^}]+\}/g, '[^/]+') + '$').test(pathname));
  assert.ok(match, `No documented path for ${method} ${pathname}`);
  const operation = match[1][method.toLowerCase()];
  assert.ok(operation, `No documented method for ${method} ${pathname}`);
  const definition = operation.responses[String(response.statusCode)] ?? operation.responses.default;
  assert.ok(definition, `No documented ${response.statusCode} response for ${method} ${pathname}`);
  if (method.toUpperCase() !== 'HEAD' && response.headers['content-type']?.startsWith('application/json')) {
    const schema = definition.content?.['application/json']?.schema;
    assert.ok(schema, `JSON response is missing a schema for ${method} ${pathname}`);
    const validate = validator(schema);
    assert.ok(validate(response.json()), `${method} ${pathname}: ${ajv.errorsText(validate.errors)}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(`Validated ${operations.size} operations and ${Object.keys(contract.components.schemas).length} schemas`);
