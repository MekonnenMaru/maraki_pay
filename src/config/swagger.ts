import type { OAS3Definition } from 'swagger-jsdoc';

/**
 * Interactive docs at /api-docs (Swagger UI).
 * Spec is defined here — route files do not use @openapi JSDoc comments.
 */
export const swaggerSpec: OAS3Definition = {
  openapi: '3.0.0',
  info: {
    title: 'Maraki Pay API',
    version: '1.0.0',
    description:
      'Maraki Pay — Ethiopian Payment Transaction Verification API. Authenticate with an API key (`X-API-Key`) or a JWT from login.',
  },
  servers: [
    { url: '/api/v1', description: 'Versioned API' },
    { url: '/api', description: 'Alias (same handlers)' },
  ],
  tags: [
    { name: 'Auth', description: 'Register, login, and session' },
    { name: 'Verification', description: 'Verify payment transactions' },
    { name: 'API Keys', description: 'Manage API credentials' },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'JWT from POST /auth/login',
      },
      apiKeyAuth: {
        type: 'apiKey',
        in: 'header',
        name: 'X-API-Key',
        description: 'Subscriber API key (prefix mp_…)',
      },
    },
    schemas: {
      Error: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          error: {
            type: 'object',
            properties: {
              message: { type: 'string' },
              code: { type: 'string' },
            },
          },
        },
      },
      VerifyRequest: {
        type: 'object',
        required: ['provider', 'reference'],
        properties: {
          provider: {
            type: 'string',
            example: 'CBE',
            description: 'Provider code (CBE, TELEBIRR, …)',
          },
          reference: {
            type: 'string',
            example: 'FT1234567890',
            description: 'Bank / wallet transaction reference',
          },
          amount: { type: 'number', example: 1500 },
          sender: { type: 'string' },
          receiver: { type: 'string' },
          merchantAccount: { type: 'string' },
          transactionDate: { type: 'string', format: 'date-time' },
        },
      },
      VerifyResult: {
        type: 'object',
        properties: {
          success: { type: 'boolean' },
          data: {
            type: 'object',
            properties: {
              requestId: { type: 'string', format: 'uuid' },
              verified: { type: 'boolean' },
              status: {
                type: 'string',
                enum: ['PENDING', 'VERIFIED', 'FAILED', 'NOT_FOUND', 'DUPLICATE'],
              },
              provider: { type: 'string' },
              reference: { type: 'string' },
              amount: { type: 'number', nullable: true },
              currency: { type: 'string', example: 'ETB' },
              sender: { type: 'string', nullable: true },
              receiver: { type: 'string', nullable: true },
              riskScore: { type: 'integer', nullable: true },
              responseTimeMs: { type: 'integer', nullable: true },
            },
          },
        },
      },
    },
  },
  paths: {
    '/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Register a subscriber',
        security: [],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'email', 'password'],
                properties: {
                  name: { type: 'string', example: 'Demo User' },
                  email: { type: 'string', format: 'email' },
                  password: { type: 'string', format: 'password', minLength: 8 },
                },
              },
            },
          },
        },
        responses: {
          '201': { description: 'Registered; returns user + JWT' },
          '400': {
            description: 'Validation error',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
          },
        },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Login and get JWT',
        security: [],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', format: 'email' },
                  password: { type: 'string', format: 'password' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'JWT and user profile' },
          '401': { description: 'Invalid credentials' },
        },
      },
    },
    '/auth/me': {
      get: {
        tags: ['Auth'],
        summary: 'Current authenticated user',
        security: [{ bearerAuth: [] }, { apiKeyAuth: [] }],
        responses: {
          '200': { description: 'User profile' },
          '401': { description: 'Unauthorized' },
        },
      },
    },
    '/auth/logout': {
      post: {
        tags: ['Auth'],
        summary: 'Logout (client should discard token)',
        security: [],
        responses: { '200': { description: 'Logged out' } },
      },
    },
    '/providers': {
      get: {
        tags: ['Verification'],
        summary: 'List active payment providers',
        security: [{ bearerAuth: [] }, { apiKeyAuth: [] }],
        responses: {
          '200': { description: 'Provider list with codes and names' },
        },
      },
    },
    '/verify': {
      post: {
        tags: ['Verification'],
        summary: 'Verify a payment transaction',
        security: [{ bearerAuth: [] }, { apiKeyAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/VerifyRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Verification result',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/VerifyResult' } },
            },
          },
          '401': { description: 'Unauthorized' },
          '402': { description: 'Insufficient credits or quota' },
          '403': { description: 'Suspended, paused, or Radar limit' },
        },
      },
    },
    '/verify/batch': {
      post: {
        tags: ['Verification'],
        summary: 'Verify multiple transactions (max 50)',
        security: [{ bearerAuth: [] }, { apiKeyAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['items'],
                properties: {
                  items: {
                    type: 'array',
                    minItems: 1,
                    maxItems: 50,
                    items: { $ref: '#/components/schemas/VerifyRequest' },
                  },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Batch results' },
          '402': { description: 'Insufficient credits or quota' },
        },
      },
    },
    '/verify/history': {
      get: {
        tags: ['Verification'],
        summary: 'Verification history for the authenticated user',
        security: [{ bearerAuth: [] }, { apiKeyAuth: [] }],
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
        ],
        responses: {
          '200': { description: 'Paginated verification logs' },
        },
      },
    },
    '/verify/{requestId}': {
      get: {
        tags: ['Verification'],
        summary: 'Get one verification by request ID',
        security: [{ bearerAuth: [] }, { apiKeyAuth: [] }],
        parameters: [
          {
            name: 'requestId',
            in: 'path',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
        responses: {
          '200': { description: 'Verification detail' },
          '404': { description: 'Not found' },
        },
      },
    },
    '/api-keys': {
      get: {
        tags: ['API Keys'],
        summary: 'List API keys',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Key list (prefix only)' } },
      },
      post: {
        tags: ['API Keys'],
        summary: 'Create an API key',
        security: [{ bearerAuth: [] }],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  name: { type: 'string', example: 'Production' },
                  expiresAt: { type: 'string', format: 'date-time', nullable: true },
                },
              },
            },
          },
        },
        responses: {
          '201': { description: 'Created; full key returned once' },
        },
      },
    },
    '/api-keys/{id}': {
      delete: {
        tags: ['API Keys'],
        summary: 'Revoke (delete) an API key',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': { description: 'Deleted' },
          '404': { description: 'Not found' },
        },
      },
    },
    '/api-keys/{id}/lock': {
      post: {
        tags: ['API Keys'],
        summary: 'Lock an API key',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: { '200': { description: 'Locked' } },
      },
    },
    '/api-keys/{id}/enable': {
      post: {
        tags: ['API Keys'],
        summary: 'Enable an API key',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: { '200': { description: 'Enabled' } },
      },
    },
    '/api-keys/{id}/disable': {
      post: {
        tags: ['API Keys'],
        summary: 'Disable an API key',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: { '200': { description: 'Disabled' } },
      },
    },
  },
};
