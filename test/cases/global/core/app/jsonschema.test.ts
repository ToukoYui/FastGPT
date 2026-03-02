import { describe, expect, it } from 'vitest';
import type { JSONSchemaInputType } from '@fastgpt/global/core/app/jsonschema';
import { jsonSchema2NodeInput } from '@fastgpt/global/core/app/jsonschema';

describe('jsonSchema2NodeInput', () => {
  it('should return correct node input for http schema', () => {
    const jsonSchema: JSONSchemaInputType = {
      type: 'object',
      properties: {
        name: { type: 'string' },
        select: { type: 'string', enum: ['11', '22'] },
        age: { type: 'number', minimum: 0, maximum: 100 },
        boolean: { type: 'boolean' },
        object: { type: 'object' },
        strArr: { type: 'array', items: { type: 'string' } },
        numArr: { type: 'array', items: { type: 'number' } },
        boolArr: { type: 'array', items: { type: 'boolean' } },
        objArr: { type: 'array', items: { type: 'object' } },
        anyArr: { type: 'array', items: { type: 'array' } }
      },
      required: ['name', 'age']
    };
    const expectResponse = [
      {
        key: 'name',
        label: 'name',
        valueType: 'string',
        toolDescription: undefined,
        required: true,
        renderTypeList: ['input', 'reference']
      },
      {
        key: 'select',
        label: 'select',
        valueType: 'string',
        toolDescription: undefined,
        required: false,
        value: '11',
        renderTypeList: ['select'],
        list: [
          {
            label: '11',
            value: '11'
          },
          {
            label: '22',
            value: '22'
          }
        ]
      },
      {
        key: 'age',
        label: 'age',
        valueType: 'number',
        toolDescription: undefined,
        required: true,
        renderTypeList: ['numberInput', 'reference'],
        max: 100,
        min: 0
      },
      {
        key: 'boolean',
        label: 'boolean',
        valueType: 'boolean',
        toolDescription: undefined,
        required: false,
        renderTypeList: ['switch']
      },
      {
        key: 'object',
        label: 'object',
        valueType: 'object',
        toolDescription: undefined,
        required: false,
        renderTypeList: ['JSONEditor', 'reference']
      },
      {
        key: 'strArr',
        label: 'strArr',
        valueType: 'arrayString',
        toolDescription: undefined,
        required: false,
        renderTypeList: ['JSONEditor', 'reference']
      },
      {
        key: 'numArr',
        label: 'numArr',
        valueType: 'arrayNumber',
        toolDescription: undefined,
        required: false,
        renderTypeList: ['JSONEditor', 'reference']
      },
      {
        key: 'boolArr',
        label: 'boolArr',
        valueType: 'arrayBoolean',
        toolDescription: undefined,
        required: false,
        renderTypeList: ['JSONEditor', 'reference']
      },
      {
        key: 'objArr',
        label: 'objArr',
        valueType: 'arrayObject',
        toolDescription: undefined,
        required: false,
        renderTypeList: ['JSONEditor', 'reference']
      },
      {
        key: 'anyArr',
        label: 'anyArr',
        valueType: 'arrayAny',
        toolDescription: undefined,
        required: false,
        renderTypeList: ['JSONEditor', 'reference']
      }
    ];
    const result = jsonSchema2NodeInput({ jsonSchema, schemaType: 'http' });

    expect(result).toEqual(expectResponse);
  });

  it('should return correct node input for mcp schema', () => {
    const jsonSchema: JSONSchemaInputType = {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'User name' },
        age: { type: 'number', minimum: 0, maximum: 100 },
        withoutDesc: { type: 'string' }
      },
      required: ['name']
    };
    const expectResponse = [
      {
        key: 'name',
        label: 'name',
        valueType: 'string',
        description: 'User name',
        toolDescription: 'User name',
        required: true,
        renderTypeList: ['input', 'reference']
      },
      {
        key: 'age',
        label: 'age',
        valueType: 'number',
        toolDescription: 'age',
        required: false,
        renderTypeList: ['numberInput', 'reference'],
        max: 100,
        min: 0
      },
      {
        key: 'withoutDesc',
        label: 'withoutDesc',
        valueType: 'string',
        toolDescription: 'withoutDesc',
        required: false,
        renderTypeList: ['input', 'reference']
      }
    ];
    const result = jsonSchema2NodeInput({ jsonSchema, schemaType: 'mcp' });

    expect(result).toEqual(expectResponse);
  });

  it('should handle nested object properties for mcp schema', () => {
    const jsonSchema: JSONSchemaInputType = {
      type: 'object',
      properties: {
        params: {
          type: 'object',
          description: 'Query parameters',
          properties: {
            start_time: { type: 'string', description: 'Start time' },
            end_time: { type: 'string', description: 'End time' }
          },
          required: ['start_time']
        }
      },
      required: ['params']
    };
    const result = jsonSchema2NodeInput({ jsonSchema, schemaType: 'mcp' });

    expect(result).toHaveLength(1);
    expect(result[0].key).toBe('params');
    expect(result[0].valueType).toBe('object');
    expect(result[0].required).toBe(true);
    expect(result[0].children).toBeDefined();
    expect(result[0].children).toHaveLength(2);
    expect(result[0].children![0]).toMatchObject({
      key: 'start_time',
      valueType: 'string',
      toolDescription: 'Start time',
      required: true
    });
    expect(result[0].children![1]).toMatchObject({
      key: 'end_time',
      valueType: 'string',
      toolDescription: 'End time',
      required: false
    });
  });

  it('should handle deeply nested objects', () => {
    const jsonSchema: JSONSchemaInputType = {
      type: 'object',
      properties: {
        A: {
          type: 'object',
          description: 'Outer object',
          properties: {
            B: {
              type: 'object',
              description: 'Inner object',
              properties: {
                C: { type: 'string', description: 'Leaf field' }
              }
            }
          }
        }
      }
    };
    const result = jsonSchema2NodeInput({ jsonSchema, schemaType: 'mcp' });

    expect(result[0].children).toHaveLength(1);
    expect(result[0].children![0].key).toBe('B');
    expect(result[0].children![0].children).toHaveLength(1);
    expect(result[0].children![0].children![0].key).toBe('C');
    expect(result[0].children![0].children![0].children).toBeUndefined();
  });

  it('should handle array of objects with nested properties', () => {
    const jsonSchema: JSONSchemaInputType = {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          description: 'List of items',
          items: {
            type: 'object',
            properties: {
              id: { type: 'number', description: 'Item ID' },
              name: { type: 'string', description: 'Item name' }
            },
            required: ['id']
          }
        }
      }
    };
    const result = jsonSchema2NodeInput({ jsonSchema, schemaType: 'mcp' });

    expect(result).toHaveLength(1);
    expect(result[0].key).toBe('items');
    expect(result[0].valueType).toBe('arrayObject');
    expect(result[0].children).toBeDefined();
    expect(result[0].children).toHaveLength(2);
    expect(result[0].children![0]).toMatchObject({
      key: 'id',
      valueType: 'number',
      required: true
    });
    expect(result[0].children![1]).toMatchObject({
      key: 'name',
      valueType: 'string',
      required: false
    });
  });

  it('should not add children for plain object without properties', () => {
    const jsonSchema: JSONSchemaInputType = {
      type: 'object',
      properties: {
        data: { type: 'object', description: 'Some data' }
      }
    };
    const result = jsonSchema2NodeInput({ jsonSchema, schemaType: 'mcp' });

    expect(result[0].key).toBe('data');
    expect(result[0].children).toBeUndefined();
  });
});
