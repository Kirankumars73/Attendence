import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  addBreakSchema,
  addManualOutageSchema,
  beaconHeartbeatSchema,
  beaconTakeoverSchema,
  changePasswordSchema,
  cohortSummaryQuerySchema,
  consentSchema,
  createCohortSchema,
  createSessionSchema,
  createTrainerSchema,
  deviceHeartbeatSchema,
  ingestSightingBatchSchema,
  issueEnrollmentCodeSchema,
  loginSchema,
  logoutSchema,
  manualOverrideSchema,
  paginationQuerySchema,
  policySchema,
  quickAddTraineeSchema,
  recomputeSessionSchema,
  redeemEnrollmentCodeSchema,
  refreshSchema,
  startSessionSchema,
  updateCohortSchema,
  updateDevicePreferencesSchema,
  updateSessionSchema,
  updateTraineeSchema,
  updateTrainerSchema,
  verifyRelayCodeRequestSchema,
} from '../packages/shared/src/index.js';

type JsonSchema = Record<string, unknown>;

interface ZodCheckLike {
  kind: string;
  value?: number;
  regex?: { source: string };
}

interface ZodDefLike {
  typeName?: string;
  innerType?: ZodSchemaLike;
  defaultValue?: () => unknown;
  schema?: ZodSchemaLike;
  checks?: ZodCheckLike[];
  value?: unknown;
  values?: unknown[];
  type?: ZodSchemaLike;
  minLength?: { value: number } | null;
  maxLength?: { value: number } | null;
  shape?: () => Record<string, ZodSchemaLike>;
  unknownKeys?: string;
  valueType?: ZodSchemaLike;
}

interface ZodSchemaLike {
  _def: ZodDefLike;
}

function isOptionalSchema(schema: ZodSchemaLike): boolean {
  const tn = schema._def.typeName;
  if (tn === 'ZodOptional' || tn === 'ZodDefault') return true;
  return false;
}

function zodToJsonSchema(schema: ZodSchemaLike): JsonSchema {
  const def = schema._def;
  switch (def.typeName) {
    case 'ZodOptional':
      return def.innerType ? zodToJsonSchema(def.innerType) : {};
    case 'ZodDefault': {
      const inner = def.innerType ? zodToJsonSchema(def.innerType) : {};
      return { ...inner, default: def.defaultValue ? def.defaultValue() : undefined };
    }
    case 'ZodNullable': {
      const inner = def.innerType ? zodToJsonSchema(def.innerType) : {};
      return { ...inner, nullable: true };
    }
    case 'ZodEffects':
      return def.schema ? zodToJsonSchema(def.schema) : {};
    case 'ZodString': {
      const out: JsonSchema = { type: 'string' };
      for (const check of def.checks ?? []) {
        if (check.kind === 'min' && check.value !== undefined) out.minLength = check.value;
        if (check.kind === 'max' && check.value !== undefined) out.maxLength = check.value;
        if (check.kind === 'email') out.format = 'email';
        if (check.kind === 'uuid') out.format = 'uuid';
        if (check.kind === 'datetime') out.format = 'date-time';
        if (check.kind === 'regex' && check.regex) out.pattern = check.regex.source;
      }
      return out;
    }
    case 'ZodNumber': {
      const out: JsonSchema = { type: 'number' };
      for (const check of def.checks ?? []) {
        if (check.kind === 'int') out.type = 'integer';
        if (check.kind === 'min' && check.value !== undefined) out.minimum = check.value;
        if (check.kind === 'max' && check.value !== undefined) out.maximum = check.value;
      }
      return out;
    }
    case 'ZodBoolean':
      return { type: 'boolean' };
    case 'ZodLiteral':
      return { const: def.value };
    case 'ZodEnum':
      return { type: 'string', enum: [...(def.values ?? [])] };
    case 'ZodArray': {
      const out: JsonSchema = {
        type: 'array',
        items: def.type ? zodToJsonSchema(def.type) : {},
      };
      if (def.minLength) out.minItems = def.minLength.value;
      if (def.maxLength) out.maxItems = def.maxLength.value;
      return out;
    }
    case 'ZodObject': {
      const shape = def.shape ? def.shape() : {};
      const properties: Record<string, JsonSchema> = {};
      const required: string[] = [];
      for (const [key, field] of Object.entries(shape)) {
        properties[key] = zodToJsonSchema(field);
        if (!isOptionalSchema(field)) {
          required.push(key);
        }
      }
      const out: JsonSchema = {
        type: 'object',
        properties,
        additionalProperties: def.unknownKeys === 'strict' ? false : true,
      };
      if (required.length > 0) out.required = required;
      return out;
    }
    case 'ZodRecord':
      return {
        type: 'object',
        additionalProperties: def.valueType ? zodToJsonSchema(def.valueType) : {},
      };
    default:
      return {};
  }
}

const schemaRegistry: Record<string, ZodSchemaLike> = {
  LoginRequest: loginSchema,
  RefreshRequest: refreshSchema,
  LogoutRequest: logoutSchema,
  ChangePasswordRequest: changePasswordSchema,
  CreateTrainerRequest: createTrainerSchema,
  UpdateTrainerRequest: updateTrainerSchema,
  PaginationQuery: paginationQuerySchema,
  Policy: policySchema,
  CreateCohortRequest: createCohortSchema,
  UpdateCohortRequest: updateCohortSchema,
  QuickAddTraineeRequest: quickAddTraineeSchema,
  UpdateTraineeRequest: updateTraineeSchema,
  RedeemEnrollmentCodeRequest: redeemEnrollmentCodeSchema,
  IssueEnrollmentCodeRequest: issueEnrollmentCodeSchema,
  ConsentRequest: consentSchema,
  UpdateDevicePreferencesRequest: updateDevicePreferencesSchema,
  DeviceHeartbeatRequest: deviceHeartbeatSchema,
  BeaconHeartbeatRequest: beaconHeartbeatSchema,
  CreateSessionRequest: createSessionSchema,
  UpdateSessionRequest: updateSessionSchema,
  StartSessionRequest: startSessionSchema,
  BeaconTakeoverRequest: beaconTakeoverSchema,
  AddBreakRequest: addBreakSchema,
  AddManualOutageRequest: addManualOutageSchema,
  IngestSightingBatchRequest: ingestSightingBatchSchema,
  VerifyRelayCodeRequest: verifyRelayCodeRequestSchema,
  ManualOverrideRequest: manualOverrideSchema,
  RecomputeSessionRequest: recomputeSessionSchema,
  CohortSummaryQuery: cohortSummaryQuerySchema,
};

type AuthKind = 'public' | 'user' | 'admin' | 'device';

interface EndpointDef {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  path: string;
  tag: string;
  summary: string;
  auth: AuthKind;
  bodySchema?: keyof typeof schemaRegistry;
  querySchema?: keyof typeof schemaRegistry;
  successStatus?: number;
  contentType?: string;
}

const endpoints: EndpointDef[] = [
  {
    method: 'get',
    path: '/healthz',
    tag: 'Health',
    summary: 'Process liveness probe',
    auth: 'public',
  },
  {
    method: 'get',
    path: '/readyz',
    tag: 'Health',
    summary: 'Database readiness & clock skew check',
    auth: 'public',
  },
  {
    method: 'get',
    path: '/v1/time',
    tag: 'Public',
    summary: 'Authoritative server UTC timestamp',
    auth: 'public',
  },
  {
    method: 'post',
    path: '/v1/enroll/redeem',
    tag: 'Enrollment',
    summary: 'Redeem single-use enrollment code for device token',
    auth: 'public',
    bodySchema: 'RedeemEnrollmentCodeRequest',
    successStatus: 201,
  },
  {
    method: 'post',
    path: '/v1/auth/login',
    tag: 'Auth',
    summary: 'Login with email and password',
    auth: 'public',
    bodySchema: 'LoginRequest',
  },
  {
    method: 'post',
    path: '/v1/auth/refresh',
    tag: 'Auth',
    summary: 'Rotate refresh token and issue new JWT',
    auth: 'public',
    bodySchema: 'RefreshRequest',
  },
  {
    method: 'post',
    path: '/v1/auth/logout',
    tag: 'Auth',
    summary: 'Revoke refresh token',
    auth: 'public',
    bodySchema: 'LogoutRequest',
    successStatus: 204,
  },
  {
    method: 'post',
    path: '/v1/auth/change-password',
    tag: 'Auth',
    summary: 'Change user password and revoke refresh tokens',
    auth: 'user',
    bodySchema: 'ChangePasswordRequest',
    successStatus: 204,
  },
  {
    method: 'get',
    path: '/v1/trainers',
    tag: 'Admin',
    summary: 'List trainer and admin users',
    auth: 'admin',
    querySchema: 'PaginationQuery',
  },
  {
    method: 'post',
    path: '/v1/trainers',
    tag: 'Admin',
    summary: 'Create trainer account',
    auth: 'admin',
    bodySchema: 'CreateTrainerRequest',
    successStatus: 201,
  },
  {
    method: 'patch',
    path: '/v1/trainers/{id}',
    tag: 'Admin',
    summary: 'Update trainer account',
    auth: 'admin',
    bodySchema: 'UpdateTrainerRequest',
  },
  {
    method: 'post',
    path: '/v1/trainers/{id}/disable',
    tag: 'Admin',
    summary: 'Disable trainer account and revoke sessions',
    auth: 'admin',
  },
  {
    method: 'get',
    path: '/v1/audit',
    tag: 'Admin',
    summary: 'List append-only audit log entries',
    auth: 'admin',
    querySchema: 'PaginationQuery',
  },
  {
    method: 'get',
    path: '/v1/policies/default',
    tag: 'Policies',
    summary: 'Get global default attendance policy',
    auth: 'user',
  },
  {
    method: 'put',
    path: '/v1/policies/default',
    tag: 'Policies',
    summary: 'Update global default attendance policy',
    auth: 'admin',
    bodySchema: 'Policy',
  },
  {
    method: 'get',
    path: '/v1/cohorts',
    tag: 'Cohorts',
    summary: 'List cohorts',
    auth: 'user',
    querySchema: 'PaginationQuery',
  },
  {
    method: 'post',
    path: '/v1/cohorts',
    tag: 'Cohorts',
    summary: 'Create cohort',
    auth: 'user',
    bodySchema: 'CreateCohortRequest',
    successStatus: 201,
  },
  {
    method: 'patch',
    path: '/v1/cohorts/{id}',
    tag: 'Cohorts',
    summary: 'Update cohort or reassign owner',
    auth: 'user',
    bodySchema: 'UpdateCohortRequest',
  },
  {
    method: 'get',
    path: '/v1/cohorts/{id}/summary',
    tag: 'Cohorts',
    summary: 'Programme-level attendance summary',
    auth: 'user',
    querySchema: 'CohortSummaryQuery',
  },
  {
    method: 'get',
    path: '/v1/cohorts/{id}/export.csv',
    tag: 'Cohorts',
    summary: 'Export formula-safe cohort summary CSV',
    auth: 'user',
    querySchema: 'CohortSummaryQuery',
    contentType: 'text/csv',
  },
  {
    method: 'get',
    path: '/v1/cohorts/{id}/policy',
    tag: 'Policies',
    summary: 'Get effective cohort policy',
    auth: 'user',
  },
  {
    method: 'put',
    path: '/v1/cohorts/{id}/policy',
    tag: 'Policies',
    summary: 'Upsert cohort policy override',
    auth: 'user',
    bodySchema: 'Policy',
  },
  {
    method: 'get',
    path: '/v1/cohorts/{id}/trainees',
    tag: 'Roster',
    summary: 'List trainees in cohort',
    auth: 'user',
    querySchema: 'PaginationQuery',
  },
  {
    method: 'post',
    path: '/v1/cohorts/{id}/trainees',
    tag: 'Roster',
    summary: 'Quick-add trainee with immediate enrollment code',
    auth: 'user',
    bodySchema: 'QuickAddTraineeRequest',
    successStatus: 201,
  },
  {
    method: 'post',
    path: '/v1/cohorts/{id}/trainees/import',
    tag: 'Roster',
    summary: 'CSV roster import (dryRun=true|false)',
    auth: 'user',
    contentType: 'multipart/form-data',
  },
  {
    method: 'patch',
    path: '/v1/trainees/{id}',
    tag: 'Roster',
    summary: 'Update trainee details',
    auth: 'user',
    bodySchema: 'UpdateTraineeRequest',
  },
  {
    method: 'post',
    path: '/v1/trainees/{id}/deactivate',
    tag: 'Roster',
    summary: 'Deactivate trainee and revoke device',
    auth: 'user',
    successStatus: 204,
  },
  {
    method: 'post',
    path: '/v1/trainees/{id}/enrollment-code',
    tag: 'Enrollment',
    summary: 'Issue or reissue single-use enrollment code',
    auth: 'user',
    bodySchema: 'IssueEnrollmentCodeRequest',
    successStatus: 201,
  },
  {
    method: 'get',
    path: '/v1/cohorts/{id}/enrollment-codes/sheet',
    tag: 'Enrollment',
    summary: 'Fetch active printable enrollment code sheet',
    auth: 'user',
  },
  {
    method: 'delete',
    path: '/v1/devices/{id}',
    tag: 'Devices',
    summary: 'Revoke trainee device',
    auth: 'user',
    successStatus: 204,
  },
  {
    method: 'get',
    path: '/v1/sessions',
    tag: 'Sessions',
    summary: 'List sessions',
    auth: 'user',
    querySchema: 'PaginationQuery',
  },
  {
    method: 'post',
    path: '/v1/sessions',
    tag: 'Sessions',
    summary: 'Schedule new session',
    auth: 'user',
    bodySchema: 'CreateSessionRequest',
    successStatus: 201,
  },
  {
    method: 'get',
    path: '/v1/sessions/{id}',
    tag: 'Sessions',
    summary: 'Get session details',
    auth: 'user',
  },
  {
    method: 'patch',
    path: '/v1/sessions/{id}',
    tag: 'Sessions',
    summary: 'Update scheduled session',
    auth: 'user',
    bodySchema: 'UpdateSessionRequest',
  },
  {
    method: 'post',
    path: '/v1/sessions/{id}/start',
    tag: 'Sessions',
    summary: 'Start session and derive BLE beacon credentials (Android host only)',
    auth: 'user',
    bodySchema: 'StartSessionRequest',
  },
  {
    method: 'post',
    path: '/v1/sessions/{id}/beacon/takeover',
    tag: 'Sessions',
    summary: 'Move BLE beacon hosting to another Android device',
    auth: 'user',
    bodySchema: 'BeaconTakeoverRequest',
  },
  {
    method: 'post',
    path: '/v1/sessions/{id}/beacon/heartbeat',
    tag: 'Sessions',
    summary: 'Record trainer beacon health heartbeat',
    auth: 'user',
    bodySchema: 'BeaconHeartbeatRequest',
  },
  {
    method: 'post',
    path: '/v1/sessions/{id}/pause',
    tag: 'Sessions',
    summary: 'Pause live session',
    auth: 'user',
  },
  {
    method: 'post',
    path: '/v1/sessions/{id}/resume',
    tag: 'Sessions',
    summary: 'Resume paused session',
    auth: 'user',
  },
  {
    method: 'post',
    path: '/v1/sessions/{id}/end',
    tag: 'Sessions',
    summary: 'End session and compute provisional attendance',
    auth: 'user',
  },
  {
    method: 'post',
    path: '/v1/sessions/{id}/reopen',
    tag: 'Sessions',
    summary: 'Reopen accidentally ended session within 15 minutes',
    auth: 'user',
  },
  {
    method: 'post',
    path: '/v1/sessions/{id}/cancel',
    tag: 'Sessions',
    summary: 'Cancel session',
    auth: 'user',
  },
  {
    method: 'post',
    path: '/v1/sessions/{id}/breaks',
    tag: 'Sessions',
    summary: 'Add scheduled break window',
    auth: 'user',
    bodySchema: 'AddBreakRequest',
    successStatus: 201,
  },
  {
    method: 'delete',
    path: '/v1/sessions/{id}/breaks/{breakId}',
    tag: 'Sessions',
    summary: 'Remove scheduled break window',
    auth: 'user',
    successStatus: 204,
  },
  {
    method: 'post',
    path: '/v1/sessions/{id}/outages',
    tag: 'Sessions',
    summary: 'Record manual beacon outage window',
    auth: 'user',
    bodySchema: 'AddManualOutageRequest',
    successStatus: 201,
  },
  {
    method: 'delete',
    path: '/v1/sessions/{id}/outages/{outageId}',
    tag: 'Sessions',
    summary: 'Delete manual beacon outage window',
    auth: 'user',
    successStatus: 204,
  },
  {
    method: 'get',
    path: '/v1/sessions/{id}/live',
    tag: 'Live',
    summary: 'Get live session attendance snapshot',
    auth: 'user',
  },
  {
    method: 'get',
    path: '/v1/sessions/{id}/live/stream',
    tag: 'Live',
    summary: 'Subscribe to SSE live roster updates (supports Last-Event-ID)',
    auth: 'user',
    contentType: 'text/event-stream',
  },
  {
    method: 'get',
    path: '/v1/sessions/{id}/report',
    tag: 'Reports',
    summary: 'Get session attendance report',
    auth: 'user',
  },
  {
    method: 'get',
    path: '/v1/sessions/{id}/export.csv',
    tag: 'Reports',
    summary: 'Export formula-safe session attendance CSV',
    auth: 'user',
    contentType: 'text/csv',
  },
  {
    method: 'post',
    path: '/v1/sessions/{id}/recompute',
    tag: 'Reports',
    summary: 'Recompute session attendance records',
    auth: 'user',
    bodySchema: 'RecomputeSessionRequest',
  },
  {
    method: 'post',
    path: '/v1/sessions/{id}/attendance/{traineeId}/override',
    tag: 'Reports',
    summary: 'Apply audited manual attendance override',
    auth: 'user',
    bodySchema: 'ManualOverrideRequest',
  },
  {
    method: 'get',
    path: '/v1/privacy/retention',
    tag: 'Privacy',
    summary: 'Get configured retention windows',
    auth: 'admin',
  },
  {
    method: 'get',
    path: '/v1/privacy/trainees/{id}/export',
    tag: 'Privacy',
    summary: 'Export trainee personal and attendance data',
    auth: 'user',
  },
  {
    method: 'post',
    path: '/v1/privacy/trainees/{id}/erase',
    tag: 'Privacy',
    summary: 'Anonymise trainee PII and revoke active device',
    auth: 'user',
  },
  {
    method: 'get',
    path: '/v1/device/me',
    tag: 'Device',
    summary: 'Get bound trainee, cohort, consent state, and policy bounds',
    auth: 'device',
  },
  {
    method: 'post',
    path: '/v1/device/consent',
    tag: 'Device',
    summary: 'Record affirmative privacy consent version',
    auth: 'device',
    bodySchema: 'ConsentRequest',
  },
  {
    method: 'patch',
    path: '/v1/device/preferences',
    tag: 'Device',
    summary: 'Set preferred BLE scan interval within policy bounds',
    auth: 'device',
    bodySchema: 'UpdateDevicePreferencesRequest',
  },
  {
    method: 'get',
    path: '/v1/device/active-sessions',
    tag: 'Device',
    summary: 'List active/upcoming sessions for cohort scan windows',
    auth: 'device',
  },
  {
    method: 'post',
    path: '/v1/device/relay-code',
    tag: 'Device',
    summary: 'Verify rotating 6-digit relay-defense code',
    auth: 'device',
    bodySchema: 'VerifyRelayCodeRequest',
  },
  {
    method: 'post',
    path: '/v1/device/sightings',
    tag: 'Device',
    summary: 'Submit batched BLE sightings (max 200 items, idempotent)',
    auth: 'device',
    bodySchema: 'IngestSightingBatchRequest',
  },
  {
    method: 'post',
    path: '/v1/device/heartbeat',
    tag: 'Device',
    summary: 'Submit device health heartbeat and state transition events',
    auth: 'device',
    bodySchema: 'DeviceHeartbeatRequest',
  },
  {
    method: 'get',
    path: '/v1/device/attendance',
    tag: 'Device',
    summary: 'List trainee own attendance history and intervals',
    auth: 'device',
  },
  {
    method: 'delete',
    path: '/v1/device',
    tag: 'Device',
    summary: 'Leave programme and revoke current device credential',
    auth: 'device',
    successStatus: 204,
  },
];

function extractPathParams(routePath: string): Array<Record<string, unknown>> {
  const matches = [...routePath.matchAll(/\{([a-zA-Z0-9_]+)\}/g)];
  return matches.map((m) => ({
    name: m[1],
    in: 'path',
    required: true,
    schema: { type: 'string' },
  }));
}

function buildOpenApi() {
  const schemas: Record<string, JsonSchema> = {
    ProblemDetails: {
      type: 'object',
      required: ['type', 'title', 'status', 'code', 'detail'],
      properties: {
        type: { type: 'string' },
        title: { type: 'string' },
        status: { type: 'integer' },
        code: { type: 'string' },
        detail: { type: 'string' },
        requestId: { type: 'string' },
      },
    },
  };

  for (const [name, zodSchema] of Object.entries(schemaRegistry)) {
    schemas[name] = zodToJsonSchema(zodSchema);
  }

  const paths: Record<string, Record<string, unknown>> = {};
  for (const ep of endpoints) {
    const pathObj = (paths[ep.path] ??= {});
    const parameters = extractPathParams(ep.path);
    if (ep.querySchema) {
      const qSchema = schemas[ep.querySchema];
      const props = (qSchema?.properties ?? {}) as Record<string, JsonSchema>;
      for (const [qName, qDef] of Object.entries(props)) {
        parameters.push({
          name: qName,
          in: 'query',
          required: false,
          schema: qDef,
        });
      }
    }

    const security =
      ep.auth === 'public'
        ? []
        : ep.auth === 'device'
          ? [{ DeviceToken: [] }]
          : [{ BearerUser: [] }];

    const op: Record<string, unknown> = {
      tags: [ep.tag],
      summary: ep.summary,
      security,
      responses: {
        [String(ep.successStatus ?? 200)]: {
          description: 'Success',
          ...(ep.contentType && ep.contentType !== 'multipart/form-data'
            ? { content: { [ep.contentType]: { schema: { type: 'string' } } } }
            : {}),
        },
        default: {
          description: 'RFC 7807 Problem Details error',
          content: {
            'application/problem+json': {
              schema: { $ref: '#/components/schemas/ProblemDetails' },
            },
          },
        },
      },
    };

    if (parameters.length > 0) op.parameters = parameters;
    if (ep.bodySchema) {
      op.requestBody = {
        required: true,
        content: {
          'application/json': {
            schema: { $ref: `#/components/schemas/${ep.bodySchema}` },
          },
        },
      };
    } else if (ep.contentType === 'multipart/form-data') {
      op.requestBody = {
        required: true,
        content: {
          'multipart/form-data': {
            schema: {
              type: 'object',
              properties: { file: { type: 'string', format: 'binary' } },
              required: ['file'],
            },
          },
        },
      };
    }

    pathObj[ep.method] = op;
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'Presence BLE Proximity Attendance API',
      version: '0.1.0',
      description:
        'Generated directly from @presence/shared Zod schemas and apps/api Express route definitions.',
    },
    servers: [{ url: 'http://127.0.0.1:4000', description: 'Local development server' }],
    components: {
      securitySchemes: {
        BearerUser: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
        DeviceToken: {
          type: 'apiKey',
          in: 'header',
          name: 'Authorization',
          description: 'Format: Device <opaque_device_token>',
        },
      },
      schemas,
    },
    paths,
  };
}

function buildHttpCollection(): string {
  const lines = [
    '# Presence API HTTP Collection',
    '@baseUrl = http://127.0.0.1:4000',
    '@trainerJwt = replace_with_access_token',
    '@deviceToken = replace_with_device_token',
    '',
    '### Health check',
    'GET {{baseUrl}}/healthz',
    '',
    '### Readiness & DB clock skew check',
    'GET {{baseUrl}}/readyz',
    '',
    '### Authoritative server time',
    'GET {{baseUrl}}/v1/time',
    '',
    '### Trainer login',
    'POST {{baseUrl}}/v1/auth/login',
    'Content-Type: application/json',
    '',
    JSON.stringify({ email: 'trainer@presence.local', password: 'ChangeMeTrainer123!' }, null, 2),
    '',
    '### List cohorts',
    'GET {{baseUrl}}/v1/cohorts',
    'Authorization: Bearer {{trainerJwt}}',
    '',
    '### Redeem enrollment code (trainee device)',
    'POST {{baseUrl}}/v1/enroll/redeem',
    'Content-Type: application/json',
    '',
    JSON.stringify(
      {
        code: 'ABCD1234',
        device: { platform: 'android', osVersion: '15', apiLevel: 35, appVersion: '1.0.0' },
      },
      null,
      2,
    ),
    '',
    '### Device profile',
    'GET {{baseUrl}}/v1/device/me',
    'Authorization: Device {{deviceToken}}',
    'X-App-Version: 1.0.0',
    'X-Platform: android',
    '',
    '### Device active sessions',
    'GET {{baseUrl}}/v1/device/active-sessions',
    'Authorization: Device {{deviceToken}}',
    'X-App-Version: 1.0.0',
    'X-Platform: android',
    '',
  ];
  return lines.join('\n');
}

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const openApiPath = path.join(repoRoot, 'docs', 'openapi.json');
const httpPath = path.join(repoRoot, 'docs', 'api.http');

fs.writeFileSync(openApiPath, `${JSON.stringify(buildOpenApi(), null, 2)}\n`, 'utf8');
fs.writeFileSync(httpPath, buildHttpCollection(), 'utf8');

console.log(
  `Generated ${path.relative(repoRoot, openApiPath)} (${endpoints.length} endpoints, ${Object.keys(schemaRegistry).length} schemas) and ${path.relative(repoRoot, httpPath)}.`,
);
