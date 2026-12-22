// [MODULE] src/core/ai-llm.js — 선택 사항인 외부 LLM(BYO Gemini / OpenAI 호환) 어댑터 (0.35.0)
//
//  - 설정(제공자·엔드포인트·모델·API 키)은 브라우저 localStorage 에만 저장한다(장면 JSON·저장소에 넣지 않는다).
//  - 자동으로 아무 곳에도 보내지 않는다 — 사용자가 [외부 AI로 해석]을 누를 때 한 번만 요청한다.
//  - 외부 LLM 이 돌려준 JSON 은 반드시 Tool Registry 로 엄격하게 검증한다: 알 수 없는 도구·잘못된 JSON·잘못된
//    매개변수는 통째로 거부하고 미리보기(preview)로 넘기지 않는다.
//  three 비의존 — fetchImpl 주입으로 헤드리스 테스트 가능.

import { AI_COMMAND_CONFIG } from "../config.js";
import { buildToolSchemaPrompt, validateToolCall, listTools, toolSchema } from "./ai-tools.js";

export const LLM_CONTRACT_VERSION = 2;

/**
 * 0.39.0 — 외부 LLM 어댑터 계약(리뷰·연동용).
 *  요청: 시스템 프롬프트(Tool Registry 스키마 텍스트) + 사용자 명령 + 장면 컨텍스트.
 *  응답: JSON 문자열 하나 { toolCalls:[{tool, params}], summary, clarify } — 아래 planSchema 가 그 계약이다.
 *  응답은 반드시 validateExternalPlan → Tool Registry validateToolCall(dry-run) → Plan Preview → [실행] → executePlan(RBAC·audit) 을 거친다.
 */
export function buildPlanResponseSchema() {
  return {
    type: "object",
    properties: {
      toolCalls: {
        type: "array",
        items: {
          type: "object",
          properties: {
            tool: { type: "string", description: "Tool Registry 에 등록된 도구 이름" },
            params: { type: "object", description: "도구별 매개변수(스키마는 TOOL SCHEMA 참고)" },
          },
          required: ["tool"],
          additionalProperties: false,
        },
      },
      summary: { type: "string", description: "한 줄 요약" },
      clarify: { type: "string", nullable: true, description: "모호할 때 되물을 질문, 아니면 null" },
    },
    required: ["toolCalls", "summary"],
    additionalProperties: false,
  };
}

function toGeminiType(type) {
  if (Array.isArray(type)) {
    const first = type.find((t) => t !== "null") || "string";
    return { type: toGeminiType(first).type, nullable: type.includes("null") };
  }
  return { type: String(type || "object").toUpperCase() };
}

/** JSON Schema → Gemini responseSchema(대문자 타입) 변환 */
export function toGeminiSchema(schema) {
  if (!schema || typeof schema !== "object") return schema;
  if (Array.isArray(schema)) return schema.map(toGeminiSchema);
  const out = {};
  if (schema.type) Object.assign(out, toGeminiType(schema.type));
  if (schema.description) out.description = schema.description;
  if (schema.enum) out.enum = schema.enum;
  if (schema.properties) {
    out.properties = {};
    for (const [key, value] of Object.entries(schema.properties)) out.properties[key] = toGeminiSchema(value);
  }
  if (schema.required) out.required = schema.required;
  if (schema.items) out.items = toGeminiSchema(schema.items);
  if (schema.minItems !== undefined) out.minItems = schema.minItems;
  if (schema.maxItems !== undefined) out.maxItems = schema.maxItems;
  if (schema.nullable) out.nullable = true;
  return out;
}

/** Gemini generationConfig.responseSchema — 계획 JSON 형식을 모델에 강제한다 */
export function buildGeminiResponseSchema() {
  return toGeminiSchema(buildPlanResponseSchema());
}

/** Tool Registry → Gemini functionDeclarations(향후 네이티브 함수 호출로 전환할 때의 계약) */
export function buildGeminiFunctionDeclarations() {
  return listTools().map((tool) => {
    const schema = toolSchema(tool);
    return { name: schema.name, description: schema.description, parameters: toGeminiSchema(schema.parameters) };
  });
}

/** Tool Registry → OpenAI 호환 function tools */
export function buildOpenAIFunctionTools() {
  return listTools().map((tool) => ({ type: "function", function: toolSchema(tool) }));
}

/** 외부 LLM 어댑터 계약 문서(코드로 노출) — 제미나이 Pro/Ultra 리뷰용 */
export function describeLLMAdapterContract() {
  const planSchema = buildPlanResponseSchema();
  return {
    version: LLM_CONTRACT_VERSION,
    status: "contract-ready · not auto-connected — 실제 호출은 사용자가 키를 저장하고 [외부 AI로 해석]을 누를 때만 한 번 일어난다",
    providers: AI_COMMAND_CONFIG.providers.map((provider) => ({ id: provider.id, label: provider.label, defaultEndpoint: provider.defaultEndpoint, defaultModel: provider.defaultModel })),
    request: {
      gemini: {
        method: "POST",
        url: "{endpoint}/models/{model}:generateContent",
        headers: { "Content-Type": "application/json", "x-goog-api-key": "<localStorage 의 키>" },
        body: { systemInstruction: "TOOL SCHEMA 텍스트", contents: [{ role: "user", parts: [{ text: "명령 + 장면 컨텍스트" }] }], generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: "buildGeminiResponseSchema()" } },
      },
      openaiCompatible: {
        method: "POST",
        url: "{endpoint}/chat/completions",
        headers: { "Content-Type": "application/json", Authorization: "Bearer <localStorage 의 키>" },
        body: { model: "{model}", temperature: 0, response_format: { type: "json_object" }, messages: [{ role: "system", content: "TOOL SCHEMA 텍스트" }, { role: "user", content: "명령 + 장면 컨텍스트" }] },
      },
    },
    response: {
      geminiTextPath: "candidates[0].content.parts[].text",
      openaiTextPath: "choices[0].message.content",
      planSchema,
      geminiResponseSchema: buildGeminiResponseSchema(),
    },
    toolSchema: {
      count: listTools().length,
      geminiFunctionDeclarations: buildGeminiFunctionDeclarations().length,
      openaiFunctionTools: buildOpenAIFunctionTools().length,
    },
    validationPipeline: [
      "extractResponseText(provider, payload)",
      "parsePlanJSON(text)",
      "validateExternalPlan(controller, raw, input)",
      "Tool Registry validateToolCall(dry-run: 정규화·경고·충돌·RBAC)",
      "Plan Preview Card → 사용자 [실행]",
      "executePlan(한 번만 이력 기록 · 감사 로그 ai.plan.execute)",
    ],
    errorCodes: [
      "not_configured", "no_fetch", "network_error", "http_error", "invalid_response", "empty_response",
      "malformed_json", "invalid_format", "disallowed_tool", "invalid_params", "too_many_tools",
      "forbidden", "console_locked", "viewer_mode", "not_running", "conflict",
    ],
    security: {
      keyStorage: "localStorage only (ar_space_paint:v2:aiExternal) — 저장소·장면 JSON·서버로 자동 전송하지 않는다",
      autoSend: false,
      userActionOnly: true,
      untrustedOutput: "모델이 돌려준 텍스트는 Tool Registry 로만 검증해 실행한다 — 자유 형식 코드·명령 실행 없음",
    },
  };
}

const DEFAULT_PROVIDER = "gemini";
const STORAGE_KEY = AI_COMMAND_CONFIG.storageKey;

function providerMeta(providerId) {
  return AI_COMMAND_CONFIG.providers.find((provider) => provider.id === providerId) || AI_COMMAND_CONFIG.providers[0];
}

export function defaultLLMConfig() {
  return {
    provider: DEFAULT_PROVIDER,
    endpoint: "",
    model: "",
    apiKey: "",
    enabled: false,
  };
}

function sanitizeEndpoint(value) {
  const text = String(value ?? "").trim().slice(0, 300);
  if (!text) return "";
  if (!/^https?:\/\//i.test(text)) return "";
  return text.replace(/\/+$/, "");
}

function sanitizeModel(value) {
  return String(value ?? "").trim().slice(0, 80);
}

function sanitizeApiKey(value) {
  return String(value ?? "").trim().slice(0, 200);
}

function normalizeProvider(value) {
  const id = String(value ?? "").trim();
  return AI_COMMAND_CONFIG.providers.some((provider) => provider.id === id) ? id : DEFAULT_PROVIDER;
}

/** 저장된 외부 AI 설정 읽기 — 저장소·값이 없거나 깨졌으면 비활성 기본값 */
export function loadLLMConfig(storage) {
  const fallback = defaultLLMConfig();
  if (!storage || typeof storage.getItem !== "function") return fallback;
  try {
    const text = storage.getItem(STORAGE_KEY);
    if (!text) return fallback;
    const raw = JSON.parse(text);
    if (!raw || typeof raw !== "object") return fallback;
    const provider = normalizeProvider(raw.provider);
    const endpoint = sanitizeEndpoint(raw.endpoint);
    const model = sanitizeModel(raw.model);
    const apiKey = sanitizeApiKey(raw.apiKey);
    return {
      provider,
      endpoint,
      model,
      apiKey,
      enabled: Boolean(apiKey && model && endpoint),
    };
  } catch (_) {
    return fallback;
  }
}

/** 외부 AI 설정 저장 — apiKey 를 비워 넘기면 저장된 키를 유지한다 */
export function saveLLMConfig(storage, input = {}) {
  const current = loadLLMConfig(storage);
  const provider = normalizeProvider(input.provider !== undefined ? input.provider : current.provider);
  const meta = providerMeta(provider);
  const endpoint = input.endpoint !== undefined ? sanitizeEndpoint(input.endpoint) : current.endpoint || meta.defaultEndpoint;
  const model = input.model !== undefined ? sanitizeModel(input.model) : current.model || meta.defaultModel;
  const apiKeyInput = input.apiKey === undefined ? "" : sanitizeApiKey(input.apiKey);
  const apiKey = apiKeyInput || current.apiKey;
  const config = {
    provider,
    endpoint,
    model,
    apiKey,
    enabled: Boolean(apiKey && model && endpoint),
  };
  if (storage && typeof storage.setItem === "function") {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch (_) {
      return { ...config, saved: false };
    }
  }
  return { ...config, saved: Boolean(storage && typeof storage.setItem === "function") };
}

/** 저장된 외부 AI 설정 삭제(키 포함) */
export function clearLLMConfig(storage) {
  if (storage && typeof storage.removeItem === "function") {
    try {
      storage.removeItem(STORAGE_KEY);
    } catch (_) {}
  }
  return defaultLLMConfig();
}

export function isExternalConfigured(config) {
  return Boolean(
    config &&
      config.enabled &&
      config.apiKey &&
      config.model &&
      config.endpoint &&
      /^https?:\/\//i.test(config.endpoint)
  );
}

export function maskApiKey(apiKey) {
  const text = String(apiKey ?? "");
  if (!text) return "";
  if (text.length <= 4) return "••••";
  return `••••${text.slice(-4)}`;
}

/** 화면·상태줄용 요약 — 키 원문은 절대 포함하지 않는다 */
export function describeLLMConfig(config) {
  if (!isExternalConfigured(config)) {
    return `외부 AI 연결 안 됨 — 내장 파서로 동작합니다 (${AI_COMMAND_CONFIG.notice})`;
  }
  const meta = providerMeta(config.provider);
  return `${meta.label} · ${config.model} · 키 ${maskApiKey(config.apiKey)} (이 브라우저에만 저장)`;
}

/** 시스템 프롬프트 — Tool Registry 스키마와 출력 JSON 형식을 강제한다 */
export function buildSystemPrompt() {
  const schema = buildToolSchemaPrompt();
  return [
    "너는 'AR 공간 플랫폼'의 AI 명령 플래너이다.",
    "사용자의 한국어/영어 자연어 명령을 아래 Tool Registry 에 등록된 도구 호출(toolCalls)로만 번역한다.",
    "규칙:",
    "1. 반드시 아래에 나열된 도구 이름만 사용한다. 없는 도구·매개변수를 지어내지 않는다.",
    "2. 실제 실행은 앱의 미리보기→[실행] 확인 절차를 거친다. 너는 toolCalls 제안만 한다.",
    `3. 한 번에 최대 ${AI_COMMAND_CONFIG.maxPlanTools}개의 도구 호출만 만든다.`,
    "4. 명령이 모호하거나 도구로 표현할 수 없으면 toolCalls 를 비우고 clarify 에 짧은 질문을 적는다.",
    "5. 대상 지정: 'selected'=지금 선택한 것, 'last'=방금 만든 것, 또는 id/이름.",
    "6. 단위는 m, 회전은 도(°). 색은 #RRGGBB.",
    "7. 출력은 JSON 객체 하나만. 코드 펜스·설명 문장을 붙이지 않는다.",
    '출력 형식: {"toolCalls":[{"tool":"도구이름","params":{}}],"summary":"한 줄 요약","clarify":null}',
    `TOOL SCHEMA (JSON):\n${schema}`,
  ].join("\n");
}

/** 사용자 프롬프트 — 지금 장면의 짧은 맥락(이름·선택)을 함께 준다 */
export function buildUserPrompt(command, { controller = null } = {}) {
  const parts = [`사용자 명령: ${JSON.stringify(String(command ?? "").trim())}`];
  if (controller) {
    try {
      const entities = controller.entityManager.list().slice(0, 30).map((entity) => ({
        id: entity.id,
        label: controller._entityLabel(entity),
        kind: entity.kind,
        category: entity.category,
        zoneId: entity.zoneId,
      }));
      const zones = controller.zoneManager.list().slice(0, 20).map((zone) => ({ id: zone.id, label: zone.label }));
      const context = {
        zones,
        entities,
        selectedEntityId: controller.entityManager.selectedId,
        selectedZoneId: controller.zoneManager.selectedId,
        platformMode: controller.platformMode,
      };
      parts.push(`현재 장면 컨텍스트(JSON): ${JSON.stringify(context)}`);
    } catch (_) {}
  }
  return parts.join("\n");
}

/** 제공자별 HTTP 요청 구성 — 키는 헤더로만 보낸다(URL 쿼리문에 넣지 않는다) */
export function buildRequest(config, command, { controller = null } = {}) {
  const provider = normalizeProvider(config && config.provider);
  const meta = providerMeta(provider);
  const endpoint = sanitizeEndpoint(config && config.endpoint) || meta.defaultEndpoint;
  const model = sanitizeModel(config && config.model) || meta.defaultModel;
  const apiKey = sanitizeApiKey(config && config.apiKey);
  const systemPrompt = buildSystemPrompt();
  const userPrompt = buildUserPrompt(command, { controller });

  if (provider === "gemini") {
    const url = `${endpoint}/models/${encodeURIComponent(model)}:generateContent`;
    return {
      provider,
      url,
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: buildGeminiResponseSchema() },
      },
    };
  }
  const base = endpoint.replace(/\/+$/, "");
  const url = base.endsWith("/chat/completions") ? base : `${base}/chat/completions`;
  return {
    provider,
    url,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: {
      model,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    },
  };
}

/** 제공자 응답 JSON 에서 모델이 만든 텍스트(JSON 문자열) 추출 */
export function extractResponseText(provider, payload) {
  if (!payload || typeof payload !== "object") return null;
  if (provider === "gemini") {
    const parts = payload.candidates && payload.candidates[0] && payload.candidates[0].content
      ? payload.candidates[0].content.parts
      : null;
    if (!Array.isArray(parts)) return null;
    const text = parts
      .map((part) => (part && typeof part.text === "string" ? part.text : ""))
      .join("")
      .trim();
    return text || null;
  }
  const message = payload.choices && payload.choices[0] ? payload.choices[0].message : null;
  if (message && typeof message.content === "string") return message.content.trim() || null;
  return null;
}

/** 모델 응답 텍스트 → JSON 객체 (코드 펜스 한 겹만 벗긴다. 깨진 JSON 은 거부) */
export function parsePlanJSON(text) {
  if (typeof text !== "string" || !text.trim()) {
    return { ok: false, error: { code: "malformed_json", message: "외부 AI 응답이 비어 있습니다." } };
  }
  let body = text.trim();
  const fence = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i.exec(body);
  if (fence) body = fence[1].trim();
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch (err) {
    return {
      ok: false,
      error: { code: "malformed_json", message: `외부 AI 응답 JSON 을 해석하지 못했습니다: ${err && err.message ? err.message : "구문 오류"}` },
    };
  }
  if (Array.isArray(parsed)) {
    return { ok: false, error: { code: "invalid_format", message: "최상위 응답은 { toolCalls: [...] } 객체여야 합니다." } };
  }
  if (!parsed || typeof parsed !== "object") {
    return { ok: false, error: { code: "invalid_format", message: "외부 AI 응답이 JSON 객체가 아닙니다." } };
  }
  if (!Array.isArray(parsed.toolCalls)) {
    return { ok: false, error: { code: "invalid_format", message: "응답에 toolCalls 배열이 없습니다." } };
  }
  return { ok: true, plan: parsed };
}

/**
 * 외부 LLM 응답(문자열 또는 파싱된 객체)을 Tool Registry 로 엄격 검증한다.
 * 하나라도 알 수 없는 도구·잘못된 매개변수·형식 오류가 있으면 계획 전체를 거부한다.
 */
export function validateExternalPlan(controller, raw, input = "") {
  const base = {
    ok: false,
    source: "external",
    input: String(input ?? ""),
    title: "외부 AI 명령",
    summary: "",
    toolCalls: [],
    readOnly: false,
    clarify: null,
    suggestions: [],
    ambiguous: false,
    confidence: 0.7,
    errors: [],
  };
  let parsed;
  if (typeof raw === "string") {
    const result = parsePlanJSON(raw);
    if (!result.ok) {
      return { ...base, clarify: result.error.message, errors: [result.error] };
    }
    parsed = result.plan;
  } else if (raw && typeof raw === "object") {
    parsed = raw;
  } else {
    return { ...base, clarify: "외부 AI 응답이 없습니다.", errors: [{ code: "malformed_json", message: "외부 AI 응답이 없습니다." }] };
  }
  if (!Array.isArray(parsed.toolCalls)) {
    return { ...base, clarify: "응답에 toolCalls 배열이 없습니다.", errors: [{ code: "invalid_format", message: "응답에 toolCalls 배열이 없습니다." }] };
  }
  const summary = typeof parsed.summary === "string" ? parsed.summary.slice(0, 200) : "";
  const clarify = typeof parsed.clarify === "string" && parsed.clarify.trim() ? parsed.clarify.trim().slice(0, 200) : null;

  if (clarify && parsed.toolCalls.length === 0) {
    return {
      ...base,
      summary,
      clarify,
      ambiguous: true,
      errors: [{ code: "ambiguous", message: clarify }],
    };
  }
  if (parsed.toolCalls.length === 0) {
    const message = "외부 AI가 도구 호출을 만들지 않았습니다.";
    return { ...base, summary, clarify: clarify || message, errors: [{ code: "empty_plan", message }] };
  }
  if (parsed.toolCalls.length > AI_COMMAND_CONFIG.maxPlanTools) {
    const message = `도구 호출이 너무 많습니다(최대 ${AI_COMMAND_CONFIG.maxPlanTools}개).`;
    return { ...base, summary, clarify: message, errors: [{ code: "too_many_tools", message }] };
  }

  const errors = [];
  const calls = [];
  for (let index = 0; index < parsed.toolCalls.length; index += 1) {
    const rawCall = parsed.toolCalls[index];
    if (!rawCall || typeof rawCall !== "object" || Array.isArray(rawCall)) {
      errors.push({ code: "invalid_format", message: `${index + 1}번째 도구 호출이 객체가 아닙니다.` });
      continue;
    }
    const tool = typeof rawCall.tool === "string" ? rawCall.tool : rawCall.name;
    const params = rawCall.params === undefined ? {} : rawCall.params;
    if (typeof tool !== "string" || !tool.trim()) {
      errors.push({ code: "invalid_format", message: `${index + 1}번째 도구 호출에 tool 이름이 없습니다.` });
      continue;
    }
    const call = { tool: tool.trim(), params };
    const step = validateToolCall(controller, call);
    if (!step.ok) {
      const err = step.error || { code: "invalid_params", message: "도구 호출이 유효하지 않습니다." };
      if (err.code === "unknown_tool") {
        errors.push({
          code: "disallowed_tool",
          message: `허용되지 않은 도구입니다: “${call.tool}” — Tool Registry에 등록된 도구만 실행할 수 있습니다.`,
        });
      } else {
        errors.push({ code: err.code, message: `${call.tool}: ${err.message}` });
      }
      continue;
    }
    calls.push({ tool: step.tool, params: step.params });
  }
  if (errors.length > 0) {
    return {
      ...base,
      summary,
      clarify: errors[0].message,
      errors,
    };
  }
  const readOnly = calls.every((call) => {
    const def = listTools().find((tool) => tool.name === call.tool);
    return def && !def.write;
  });
  return {
    ...base,
    ok: true,
    title: typeof parsed.title === "string" && parsed.title.trim() ? parsed.title.trim().slice(0, 40) : base.title,
    summary: summary || "외부 AI가 제안한 도구 호출입니다.",
    toolCalls: calls,
    readOnly,
    clarify: null,
    errors: [],
  };
}

/**
 * 외부 LLM 에 명령을 한 번 보내고 응답을 검증해 계획을 돌려준다.
 * fetchImpl 을 주입하면 테스트에서 네트워크 없이 검증할 수 있다.
 */
export async function requestExternalPlan(controller, config, rawCommand, { fetchImpl = null } = {}) {
  const input = String(rawCommand ?? "").trim().slice(0, AI_COMMAND_CONFIG.maxCommandLength);
  const base = { ok: false, source: "external", input, title: "외부 AI 명령", summary: "", toolCalls: [], readOnly: false, clarify: null, suggestions: [], ambiguous: false, confidence: 0.7, errors: [] };
  if (!input) {
    const message = "명령을 입력해 주세요 — 예: 안내 위젯 추가해줘";
    return { ...base, clarify: message, errors: [{ code: "empty_command", message }] };
  }
  if (!isExternalConfigured(config)) {
    const message = "외부 AI가 설정되지 않았습니다 — 접이식 [외부 AI 연결 설정]에서 제공자·모델·API 키를 먼저 저장해 주세요.";
    return { ...base, clarify: message, errors: [{ code: "not_configured", message }] };
  }
  const fetcher = fetchImpl || (typeof fetch === "function" ? fetch : null);
  if (!fetcher) {
    const message = "이 환경에서는 외부 AI 요청(fetch)을 보낼 수 없습니다.";
    return { ...base, clarify: message, errors: [{ code: "no_fetch", message }] };
  }
  const request = buildRequest(config, input, { controller });
  let response;
  try {
    response = await fetcher(request.url, {
      method: "POST",
      headers: request.headers,
      body: JSON.stringify(request.body),
    });
  } catch (err) {
    const message = `외부 AI 요청에 실패했습니다: ${err && err.message ? err.message : "네트워크 오류"}`;
    return { ...base, clarify: message, errors: [{ code: "network_error", message }] };
  }
  if (!response || !response.ok) {
    const status = response && response.status ? response.status : "?";
    const message = `외부 AI가 오류를 반환했습니다 (HTTP ${status}).`;
    return { ...base, clarify: message, errors: [{ code: "http_error", message, status }] };
  }
  let payload;
  try {
    payload = await response.json();
  } catch (err) {
    const message = "외부 AI 응답을 JSON 으로 읽지 못했습니다.";
    return { ...base, clarify: message, errors: [{ code: "invalid_response", message }] };
  }
  const text = extractResponseText(request.provider, payload);
  if (!text) {
    const reason = payload && payload.promptFeedback && payload.promptFeedback.blockReason ? ` (${payload.promptFeedback.blockReason})` : "";
    const message = `외부 AI 응답에 텍스트가 없습니다${reason}.`;
    return { ...base, clarify: message, errors: [{ code: "empty_response", message }] };
  }
  const validated = validateExternalPlan(controller, text, input);
  return validated;
}
