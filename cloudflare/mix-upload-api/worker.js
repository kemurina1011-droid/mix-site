const ALLOWED_ORIGINS = new Set([
  "https://mix.kemurina.com",
  "https://kemurinabgm.com",
  "https://www.kemurinabgm.com",
]);

const ALLOWED_EXTENSIONS = new Set([
  "wav",
  "mp3",
  "flac",
  "aif",
  "aiff",
  "zip",
]);

const MAX_FILE_SIZE = 1024 * 1024 * 1024;
const URL_EXPIRY_SECONDS = 600;
const FORM_SESSION_LIFETIME_SECONDS = 60 * 60;
const FORM_SESSION_RENEWAL_GRACE_SECONDS = 24 * 60 * 60;

const TURNSTILE_VERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

const TURNSTILE_ACTION = "mix_request";

const PLAN_MAP = {
  short: {
    label: "Short",
    price: 2500,
  },
  onechorus: {
    label: "ワンコーラス",
    price: 3500,
  },
  full: {
    label: "フルコーラス",
    price: 5000,
  },
};

const PAYMENT_METHOD_MAP = {
  bank: "銀行振込",
  applepay: "Apple Pay",
  googlepay: "Google Pay",
  card: "各種クレジットカード",
  paypay: "PayPay",
};

const DISCOUNT_MAP = {
  "delivery-flex": "納期お任せ割引",
  "bank-transfer": "銀行振込割引",
  "no-correction": "補正不要割引",
  repeat: "継続依頼割引",
  referral: "ご友人紹介割引",
  none: "なし",
};

export default {
  async fetch(request, env) {
    const origin =
      request.headers.get("Origin") || "";

    const isAllowedOrigin =
      ALLOWED_ORIGINS.has(origin);

    const corsHeaders =
      createCorsHeaders(
        origin,
        isAllowedOrigin
      );

    if (request.method === "OPTIONS") {
      if (!isAllowedOrigin) {
        return new Response(null, {
          status: 403,
          headers: corsHeaders,
        });
      }

      return new Response(null, {
        status: 204,
        headers: corsHeaders,
      });
    }

    if (request.method !== "POST") {
      return jsonResponse(
        {
          error: "Method not allowed",
        },
        405,
        corsHeaders
      );
    }

    if (!isAllowedOrigin) {
      return jsonResponse(
        {
          error: "Origin not allowed",
        },
        403,
        corsHeaders
      );
    }

    const url =
      new URL(request.url);

    try {
      if (
        url.pathname ===
        "/create-form-session"
      ) {
        validateTurnstileEnvironmentVariables(
          env
        );

        return await handleCreateFormSession(
          request,
          env,
          corsHeaders
        );
      }

      if (
        url.pathname ===
        "/presign"
      ) {
        validateR2EnvironmentVariables(
          env
        );

        validateFormSessionEnvironmentVariables(
          env
        );

        const session =
          await requireFormSession(
            request,
            env
          );

        return await handlePresign(
          request,
          env,
          corsHeaders,
          session
        );
      }

      if (
        url.pathname ===
        "/submit-project"
      ) {
        validateSupabaseEnvironmentVariables(
          env
        );

        validateFormSessionEnvironmentVariables(
          env
        );

        const session =
          await requireFormSession(
            request,
            env
          );

        return await handleSubmitProject(
          request,
          env,
          corsHeaders,
          session
        );
      }

      return jsonResponse(
        {
          error: "Not found",
        },
        404,
        corsHeaders
      );
    } catch (error) {
      if (!(error instanceof HttpError)) console.error("Worker processing failed", error?.name);

      const status =
        error instanceof HttpError
          ? error.status
          : 500;

      return jsonResponse(
        {
          error:
            error instanceof HttpError ? error.message : "処理に失敗しました。時間をおいて再試行してください。",
        },
        status,
        corsHeaders
      );
    }
  },
};

function createCorsHeaders(
  origin,
  isAllowedOrigin
) {
  return {
    "Access-Control-Allow-Origin":
      isAllowedOrigin
        ? origin
        : "https://kemurinabgm.com",

    "Access-Control-Allow-Methods":
      "POST, OPTIONS",

    "Access-Control-Allow-Headers":
      "Content-Type, Authorization",

    "Access-Control-Max-Age":
      "86400",

    Vary: "Origin",
  };
}

async function handleCreateFormSession(
  request,
  env,
  corsHeaders
) {
  const body = await readJson(request);

  const turnstileToken =
    String(
      body.turnstileToken || ""
    ).trim();

  if (
    !turnstileToken ||
    turnstileToken.length > 4096
  ) {
    return jsonResponse(
      {
        error:
          "セキュリティ確認を完了してください。",
      },
      400,
      corsHeaders
    );
  }

  const remoteIp =
    request.headers.get(
      "CF-Connecting-IP"
    ) || "";

  const verifyBody =
    new URLSearchParams({
      secret:
        env.TURNSTILE_SECRET_KEY,

      response:
        turnstileToken,

      idempotency_key:
        crypto.randomUUID(),
    });

  if (remoteIp) {
    verifyBody.set(
      "remoteip",
      remoteIp
    );
  }

  const verifyResponse =
    await fetch(
      TURNSTILE_VERIFY_URL,
      {
        method: "POST",

        headers: {
          "Content-Type":
            "application/x-www-form-urlencoded",
        },

        body:
          verifyBody.toString(),
      }
    );

  const verification =
    await verifyResponse.json();

  if (
    !verifyResponse.ok ||
    !verification.success ||
    verification.action !==
      TURNSTILE_ACTION ||
    !ALLOWED_ORIGINS.has(
      `https://${verification.hostname}`
    )
  ) {
    console.warn(
      "Turnstile verification failed",
      {
        success:
          verification.success,

        action:
          verification.action,

        hostname:
          verification.hostname,

        errorCodes:
          verification[
            "error-codes"
          ] || [],
      }
    );

    return jsonResponse(
      {
        error:
          "セキュリティ確認に失敗しました。画面内で確認をやり直してください。",
      },
      403,
      corsHeaders
    );
  }

  let previousSession = null;
  if (body.previousSessionToken !== undefined) {
    const previous = body.previousSessionToken;
    previousSession = typeof previous === "string" && previous.length <= 2048 &&
      await verifyFormSession(previous, env.FORM_SESSION_SECRET, FORM_SESSION_RENEWAL_GRACE_SECONDS);
    if (!previousSession) throw new HttpError(403, "受付番号を引き継げませんでした。Xからご連絡ください。");
  }
  const requestId = previousSession?.requestId ?? crypto.randomUUID();

  const now =
    Math.floor(
      Date.now() / 1000
    );

  const expiresAt =
    now +
    FORM_SESSION_LIFETIME_SECONDS;

  const sessionToken =
    await signFormSession(
      {
        version: 1,
        purpose: "mix-request",
        requestId,
        issuedAt: now,
        expiresAt,
      },
      env.FORM_SESSION_SECRET
    );

  return jsonResponse(
    {
      success: true,
      requestId,
      sessionToken,
      expiresAt,
    },
    201,
    corsHeaders
  );
}

async function handlePresign(
  request,
  env,
  corsHeaders,
  session
) {
  const body = await readJson(request);

  const fileName =
    String(
      body.fileName || ""
    ).trim();

  const fileSize =
    Number(
      body.fileSize || 0
    );

  const contentType =
    String(
      body.contentType ||
        "application/octet-stream"
    ).trim();

  const suppliedRequestId =
    String(
      body.requestId || ""
    ).trim();

  if (
    suppliedRequestId !==
    session.requestId
  ) {
    return jsonResponse(
      {
        error:
          "受付セッションが一致しません。",
      },
      403,
      corsHeaders
    );
  }

  if (!fileName) {
    return jsonResponse(
      {
        error:
          "ファイル名がありません。",
      },
      400,
      corsHeaders
    );
  }

  if (
    !Number.isFinite(fileSize) ||
    fileSize <= 0
  ) {
    return jsonResponse(
      {
        error:
          "ファイル容量が不正です。",
      },
      400,
      corsHeaders
    );
  }

  if (
    fileSize >
    MAX_FILE_SIZE
  ) {
    return jsonResponse(
      {
        error:
          "1ファイルの上限は1GBです。",
      },
      400,
      corsHeaders
    );
  }

  const extension =
    getExtension(fileName);

  if (
    !ALLOWED_EXTENSIONS.has(
      extension
    )
  ) {
    return jsonResponse(
      {
        error:
          "対応形式は WAV / MP3 / FLAC / AIF / AIFF / ZIP です。",
      },
      400,
      corsHeaders
    );
  }

  const requestId =
    isValidRequestId(
      suppliedRequestId
    )
      ? suppliedRequestId
      : crypto.randomUUID();

  const activity = sanitizeObjectSegment(body.clientName, "活動名未入力", 100);
  const title = sanitizeObjectSegment(body.songTitle, "曲名未入力", 140);
  const original = sanitizeObjectSegment(fileName.slice(0, fileName.lastIndexOf(".")), "音源", 240);
  const objectKey = "requests/" + requestId + "/" +
    [activity, title, original, crypto.randomUUID()].join("_") + "." + extension;

  const uploadUrl =
    await createPresignedPutUrl({
      accountId:
        env.R2_ACCOUNT_ID,

      accessKeyId:
        env.R2_ACCESS_KEY_ID,

      secretAccessKey:
        env.R2_SECRET_ACCESS_KEY,

      bucketName:
        env.R2_BUCKET_NAME,

      objectKey,

      contentType,

      expiresIn:
        URL_EXPIRY_SECONDS,
    });

  return jsonResponse(
    {
      requestId,
      objectKey,
      uploadUrl,
      originalFileName:
        fileName,
      fileSize,
      contentType,
      expiresIn:
        URL_EXPIRY_SECONDS,
    },
    200,
    corsHeaders
  );
}

async function handleSubmitProject(
  request,
  env,
  corsHeaders,
  session
) {
  const body = await readJson(request);

  const requestId =
    String(
      body.requestId || ""
    ).trim();

  const clientName =
    String(
      body.clientName || ""
    ).trim();

  const email =
    String(
      body.email || ""
    ).trim();

  const xAccount =
    String(
      body.xAccount || ""
    ).trim();

  const songTitle =
    String(
      body.songTitle || ""
    ).trim();

  const requestType =
    String(
      body.requestType || ""
    ).trim();

  const paymentMethod =
    String(
      body.paymentMethod || ""
    ).trim();

  const discount =
    String(
      body.discount || ""
    ).trim();

  const deadlineRaw =
    String(
      body.deadline || ""
    ).trim();

  const keyChange =
    String(
      body.keyChange || ""
    ).trim();

  const originalUrl =
    String(
      body.originalUrl || ""
    ).trim();

  const referenceUrl =
    String(
      body.referenceUrl || ""
    ).trim();

  const externalAudioUrl =
    String(
      body.externalAudioUrl || ""
    ).trim();

  const message =
    String(
      body.message || ""
    ).trim();

  const uploadedFiles =
    normalizeUploadedFiles(
      body.uploadedFiles
    );

  if (!isUuid(requestId)) {
    return jsonResponse(
      {
        error:
          "受付IDが不正です。",
      },
      400,
      corsHeaders
    );
  }

  if (
    requestId !==
    session.requestId
  ) {
    return jsonResponse(
      {
        error:
          "受付セッションが一致しません。",
      },
      403,
      corsHeaders
    );
  }

  if (!clientName) {
    return jsonResponse(
      {
        error:
          "お名前・活動名がありません。",
      },
      400,
      corsHeaders
    );
  }

  if (
    !PLAN_MAP[
      requestType
    ]
  ) {
    return jsonResponse(
      {
        error:
          "依頼種別が不正です。",
      },
      400,
      corsHeaders
    );
  }

  const validationError =
    validateProjectInput({
      clientName,
      email,
      xAccount,
      songTitle,
      deadlineRaw,
      keyChange,
      originalUrl,
      referenceUrl,
      externalAudioUrl,
      message,
      uploadedFiles,
      requestId,
    });

  if (validationError) {
    return jsonResponse(
      {
        error:
          validationError,
      },
      400,
      corsHeaders
    );
  }

  await verifyUploadedFiles(uploadedFiles, env);

  const contactParts = [];

  if (xAccount) {
    contactParts.push(
      `X: ${xAccount}`
    );
  }

  if (email) {
    contactParts.push(
      `Email: ${email}`
    );
  }

  const memoLines = [
    `Web受付ID: ${requestId}`,

    keyChange
      ? `キー変更: ${keyChange}`
      : "",

    discount
      ? `割引: ${
          DISCOUNT_MAP[
            discount
          ] || discount
        }`
      : "",

    originalUrl
      ? `本家URL: ${originalUrl}`
      : "",

    referenceUrl
      ? `参考URL: ${referenceUrl}`
      : "",

    deadlineRaw
      ? `希望納期（入力値）: ${deadlineRaw}`
      : "",

    message
      ? `ご要望: ${message}`
      : "",
  ].filter(Boolean);

  if (
    uploadedFiles.length > 0
  ) {
    memoLines.push("");

    memoLines.push(
      "【R2アップロードファイル】"
    );

    uploadedFiles.forEach(
      (file, index) => {
        memoLines.push(
          `${index + 1}. ${
            file.originalFileName
          }`,

          `   容量: ${formatBytes(
            file.fileSize
          )}`,

          `   保存先: ${
            file.objectKey
          }`
        );
      }
    );
  }

  const projectPayload = {
    id:
      requestId,

    user_id:
      env.MIX_MANAGER_USER_ID,

    client_name:
      clientName,

    contact:
      contactParts.join(" / ") ||
      null,

    song_title:
      songTitle || null,

    plan:
      PLAN_MAP[
        requestType
      ].label,

    price:
      PLAN_MAP[
        requestType
      ].price,

    deadline:
      normalizeIsoDate(
        deadlineRaw
      ),

    first_submit_date:
      null,

    status:
      "受付",

    payment_status:
      "未入金",

    revision_count:
      0,

    material_url:
      externalAudioUrl ||
      null,

    delivery_url:
      null,

    invoice_url:
      null,

    memo:
      memoLines.join("\n") ||
      null,

    is_archived:
      false,

    payment_method:
      PAYMENT_METHOD_MAP[
        paymentMethod
      ] ||
      paymentMethod ||
      "未設定",
  };

  const supabaseUrl =
    String(
      env.SUPABASE_URL
    )
      .trim()
      .replace(
        /\/+$/,
        ""
      );

  const response =
    await fetch(
      `${supabaseUrl}/rest/v1/projects`,
      {
        method: "POST",

        headers: {
          apikey:
            env.SUPABASE_SECRET_KEY,

          "Content-Type":
            "application/json",

          Prefer:
            "return=representation",
        },

        body:
          JSON.stringify(
            projectPayload
          ),
      }
    );

  const responseText =
    await response.text();

  let responseData = null;

  if (responseText) {
    try {
      responseData =
        JSON.parse(
          responseText
        );
    } catch {
      responseData =
        responseText;
    }
  }

  if (!response.ok) {
    const duplicate =
      response.status === 409 && responseData?.code === "23505";

    if (duplicate) {
      return jsonResponse(
        {
          success: true,
          alreadyRegistered:
            true,
          requestId,
        },
        200,
        corsHeaders
      );
    }

    console.error(
      "Supabase insert error:",
      {
        status:
          response.status,

        code: responseData?.code,
      }
    );

    return jsonResponse(
      {
        error:
          "MIX Managerへの登録に失敗しました。",

      },
      502,
      corsHeaders
    );
  }

  return jsonResponse(
    {
      success: true,

      alreadyRegistered:
        false,

      requestId,

    },
    201,
    corsHeaders
  );
}

function validateTurnstileEnvironmentVariables(
  env
) {
  validateEnvironmentVariables(
    env,
    [
      "TURNSTILE_SECRET_KEY",
      "FORM_SESSION_SECRET",
    ]
  );
}

function validateFormSessionEnvironmentVariables(
  env
) {
  validateEnvironmentVariables(
    env,
    [
      "FORM_SESSION_SECRET",
    ]
  );
}

async function requireFormSession(
  request,
  env
) {
  const authorization =
    request.headers.get(
      "Authorization"
    ) || "";

  if (
    !authorization.startsWith(
      "Bearer "
    )
  ) {
    throw new HttpError(
      401,
      "セキュリティ確認が必要です。"
    );
  }

  const token =
    authorization
      .slice(7)
      .trim();

  const session =
    await verifyFormSession(
      token,
      env.FORM_SESSION_SECRET
    );

  if (!session) {
    throw new HttpError(
      401,
      "セキュリティ確認の有効期限が切れました。画面内で確認をやり直してください。"
    );
  }

  return session;
}

async function signFormSession(
  payload,
  secret
) {
  const encodedPayload =
    base64UrlEncode(
      new TextEncoder().encode(
        JSON.stringify(
          payload
        )
      )
    );

  const signature =
    await hmac(
      new TextEncoder().encode(
        secret
      ),
      encodedPayload
    );

  return (
    `${encodedPayload}.` +
    base64UrlEncode(
      signature
    )
  );
}

async function verifyFormSession(
  token,
  secret,
  graceSeconds = 0
) {
  const parts =
    String(
      token || ""
    ).split(".");

  if (
    parts.length !== 2
  ) {
    return null;
  }

  const [
    encodedPayload,
    encodedSignature,
  ] = parts;

  const expectedSignature =
    await hmac(
      new TextEncoder().encode(
        secret
      ),
      encodedPayload
    );

  let suppliedSignature;

  try {
    suppliedSignature =
      base64UrlDecode(
        encodedSignature
      );
  } catch {
    return null;
  }

  if (
    suppliedSignature.length !==
      expectedSignature.length ||
    !timingSafeEqual(
      suppliedSignature,
      expectedSignature
    )
  ) {
    return null;
  }

  let payload;

  try {
    payload =
      JSON.parse(
        new TextDecoder().decode(
          base64UrlDecode(
            encodedPayload
          )
        )
      );
  } catch {
    return null;
  }

  const now =
    Math.floor(
      Date.now() / 1000
    );

  if (
    payload?.version !== 1 ||
    payload?.purpose !==
      "mix-request" ||
    !isUuid(
      payload?.requestId
    ) ||
    !Number.isInteger(
      payload?.issuedAt
    ) ||
    !Number.isInteger(
      payload?.expiresAt
    ) ||
    payload.expiresAt <= now - graceSeconds ||
    payload.issuedAt >
      now + 60 ||
    payload.expiresAt -
      payload.issuedAt >
      FORM_SESSION_LIFETIME_SECONDS
  ) {
    return null;
  }

  return payload;
}

function timingSafeEqual(
  left,
  right
) {
  if (
    left.length !==
    right.length
  ) {
    return false;
  }

  let difference = 0;

  for (
    let index = 0;
    index < left.length;
    index += 1
  ) {
    difference |=
      left[index] ^
      right[index];
  }

  return difference === 0;
}

function base64UrlEncode(
  bytes
) {
  let binary = "";

  for (
    const byte of bytes
  ) {
    binary +=
      String.fromCharCode(
        byte
      );
  }

  return btoa(binary)
    .replace(
      /\+/g,
      "-"
    )
    .replace(
      /\//g,
      "_"
    )
    .replace(
      /=+$/g,
      ""
    );
}

function base64UrlDecode(
  value
) {
  const normalized =
    value
      .replace(
        /-/g,
        "+"
      )
      .replace(
        /_/g,
        "/"
      );

  const padding =
    "=".repeat(
      (
        4 -
        (
          normalized.length %
          4
        )
      ) %
        4
    );

  const binary =
    atob(
      normalized +
        padding
    );

  return Uint8Array.from(
    binary,
    (character) =>
      character.charCodeAt(
        0
      )
  );
}

function validateProjectInput(
  input
) {
  if (
    !input.email &&
    !input.xAccount
  ) {
    return "Xアカウントまたはメールアドレスのどちらか一方を入力してください。";
  }

  if (
    input.clientName.length >
    100
  ) {
    return "お名前・活動名は100文字以内で入力してください。";
  }

  if (
    input.email &&
    (
      input.email.length >
        254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
        input.email
      )
    )
  ) {
    return "メールアドレスの形式を確認してください。";
  }

  if (
    input.xAccount.length >
    100
  ) {
    return "Xアカウントは100文字以内で入力してください。";
  }

  if (
    input.songTitle.length >
    200
  ) {
    return "曲名は200文字以内で入力してください。";
  }

  if (
    input.keyChange.length >
    50
  ) {
    return "キー変更欄は50文字以内で入力してください。";
  }

  if (
    input.message.length >
    3000
  ) {
    return "ご要望・備考は3000文字以内で入力してください。";
  }

  for (
    const urlValue of [
      input.originalUrl,
      input.referenceUrl,
      input.externalAudioUrl,
    ]
  ) {
    if (
      urlValue &&
      !isSafeHttpUrl(
        urlValue
      )
    ) {
      return "URL欄にはhttpまたはhttpsのURLを入力してください。";
    }
  }

  if (
    input.deadlineRaw &&
    !normalizeIsoDate(
      input.deadlineRaw
    )
  ) {
    return "希望納期の日付を確認してください。";
  }

  if (!input.externalAudioUrl && !input.uploadedFiles.length) {
    return "音源ファイルまたは外部音源URLを提出してください。";
  }

  if (
    input.uploadedFiles.length >
    10
  ) {
    return "アップロードファイルは最大10件です。";
  }

  let totalBytes = 0;

  const requiredPrefix =
    `requests/${input.requestId}/`;

  for (
    const file of
    input.uploadedFiles
  ) {
    if (
      !file.originalFileName || !file.objectKey.startsWith(requiredPrefix) ||
      !ALLOWED_EXTENSIONS.has(getExtension(file.objectKey)) ||
      !/^[^/\\]+$/.test(file.objectKey.slice(requiredPrefix.length))
    ) {
      return "アップロードファイルの受付IDが一致しません。";
    }

    if (
      !Number.isSafeInteger(file.fileSize) || file.fileSize <= 0 ||
      file.fileSize >
        MAX_FILE_SIZE
    ) {
      return "アップロードファイルの容量が不正です。";
    }

    totalBytes +=
      file.fileSize;
  }

  if (
    totalBytes >
    3 *
      1024 *
      1024 *
      1024
  ) {
    return "アップロードファイルの合計容量が3GBを超えています。";
  }

  return "";
}

function isSafeHttpUrl(
  value
) {
  if (
    value.length > 2048
  ) {
    return false;
  }

  try {
    const parsed =
      new URL(value);

    return (
      parsed.protocol ===
        "https:" ||
      parsed.protocol ===
        "http:"
    );
  } catch {
    return false;
  }
}

class HttpError extends Error {
  constructor(
    status,
    message
  ) {
    super(message);

    this.name =
      "HttpError";

    this.status =
      status;
  }
}

function normalizeUploadedFiles(
  value
) {
  if (
    !Array.isArray(
      value
    )
  ) {
    return [];
  }

  return value
    .map((file) => ({
      originalFileName:
        String(
          file
            ?.originalFileName ||
            ""
        ).trim(),

      objectKey:
        String(
          file?.objectKey ||
            ""
        ).trim(),

      fileSize:
        Number(
          file?.fileSize ||
            0
        ),

      contentType:
        String(
          file?.contentType ||
            "application/octet-stream"
        ).trim(),
    }));
}

function normalizeIsoDate(
  value
) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(
      value
    )
  ) {
    return null;
  }

  const date =
    new Date(
      `${value}T00:00:00Z`
    );

  if (
    Number.isNaN(
      date.getTime()
    )
  ) {
    return null;
  }

  return value;
}

function formatBytes(
  bytes
) {
  if (
    !Number.isFinite(
      bytes
    ) ||
    bytes <= 0
  ) {
    return "0 B";
  }

  const units = [
    "B",
    "KB",
    "MB",
    "GB",
  ];

  const unitIndex =
    Math.min(
      Math.floor(
        Math.log(bytes) /
          Math.log(1024)
      ),
      units.length - 1
    );

  const value =
    bytes /
    1024 ** unitIndex;

  return `${value.toFixed(
    unitIndex >= 2
      ? 2
      : 0
  )} ${units[unitIndex]}`;
}

function jsonResponse(
  data,
  status,
  corsHeaders
) {
  return new Response(
    JSON.stringify(
      data
    ),
    {
      status,

      headers: {
        ...corsHeaders,

        "Content-Type":
          "application/json; charset=UTF-8",

        "Cache-Control":
          "no-store",
      },
    }
  );
}

function validateR2EnvironmentVariables(
  env
) {
  validateEnvironmentVariables(
    env,
    [
      "R2_ACCOUNT_ID",
      "R2_ACCESS_KEY_ID",
      "R2_SECRET_ACCESS_KEY",
      "R2_BUCKET_NAME",
    ]
  );
}

function validateSupabaseEnvironmentVariables(
  env
) {
  validateEnvironmentVariables(
    env,
    [
      "SUPABASE_URL",
      "SUPABASE_SECRET_KEY",
      "MIX_MANAGER_USER_ID",
    ]
  );

  if (
    !isUuid(
      env.MIX_MANAGER_USER_ID
    )
  ) {
    throw new Error(
      "MIX_MANAGER_USER_IDの形式が不正です。"
    );
  }
}

function validateEnvironmentVariables(
  env,
  names
) {
  const missingVariables =
    names.filter(
      (name) =>
        !env[name]
    );

  if (
    missingVariables.length >
    0
  ) {
    throw new Error(
      `Missing environment variables: ${
        missingVariables.join(
          ", "
        )
      }`
    );
  }
}

function getExtension(
  fileName
) {
  const index =
    fileName.lastIndexOf(
      "."
    );

  if (index === -1) {
    return "";
  }

  return fileName
    .slice(
      index + 1
    )
    .toLowerCase();
}

function sanitizeObjectSegment(value, fallback, maxBytes) {
  const cleaned = (typeof value === "string" ? value : "").slice(0, 2048).normalize("NFC")
    .replace(/[\p{Cc}\p{Cf}\p{Cs}<>:"/\\|?*#%]/gu, "_")
    .replace(/\s+/gu, "_")
    .replace(/_+/g, "_")
    .replace(/^[._-]+|[._-]+$/g, "");
  const encoder = new TextEncoder();
  let result = "", bytes = 0;
  for (const char of cleaned) {
    bytes += encoder.encode(char).length;
    if (bytes > maxBytes) break;
    result += char;
  }
  return result.replace(/[._-]+$/g, "") || fallback;
}

async function verifyUploadedFiles(files, env) {
  if (!files.length) return;
  validateR2EnvironmentVariables(env);
  await Promise.all(files.map(async file => {
    const url = await createPresignedPutUrl({
      accountId: env.R2_ACCOUNT_ID, accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY, bucketName: env.R2_BUCKET_NAME,
      objectKey: file.objectKey, method: "HEAD", expiresIn: 60,
    });
    const response = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(8000) });
    if (response.status === 404 || (response.ok && Number(response.headers.get("Content-Length")) !== file.fileSize)) {
      throw new HttpError(400, "アップロード済み音源を確認できませんでした。ファイルを選び直して再送してください。");
    }
    if (!response.ok) throw new HttpError(502, "音源を確認できませんでした。時間をおいて再試行してください。");
  }));
}

function isValidRequestId(
  value
) {
  return /^[a-zA-Z0-9_-]{8,100}$/.test(
    value
  );
}

function isUuid(
  value
) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(
      value || ""
    ).trim()
  );
}

async function createPresignedPutUrl({
  accountId,
  accessKeyId,
  secretAccessKey,
  bucketName,
  objectKey,
  contentType,
  expiresIn,
  method = "PUT",
}) {
  const signedHeaders = method === "PUT" ? "content-type;host" : "host";

  const service =
    "s3";

  const region =
    "auto";

  const host =
    `${accountId}.r2.cloudflarestorage.com`;

  const encodedBucketName =
    encodeRfc3986(
      bucketName
    );

  const encodedKey =
    objectKey
      .split("/")
      .map((segment) =>
        encodeRfc3986(
          segment
        )
      )
      .join("/");

  const canonicalUri =
    `/${encodedBucketName}/${encodedKey}`;

  const now =
    new Date();

  const amzDate =
    toAmzDate(
      now
    );

  const dateStamp =
    amzDate.slice(
      0,
      8
    );

  const credentialScope =
    `${dateStamp}/${region}/${service}/aws4_request`;

  const queryParameters = {
    "X-Amz-Algorithm":
      "AWS4-HMAC-SHA256",

    "X-Amz-Credential":
      `${accessKeyId}/${credentialScope}`,

    "X-Amz-Date":
      amzDate,

    "X-Amz-Expires":
      String(
        expiresIn
      ),

    "X-Amz-SignedHeaders": signedHeaders,
  };

  const canonicalQueryString =
    Object.entries(
      queryParameters
    )
      .sort(
        (
          [keyA],
          [keyB]
        ) =>
          keyA.localeCompare(
            keyB
          )
      )
      .map(
        (
          [key, value]
        ) =>
          `${encodeRfc3986(
            key
          )}=${encodeRfc3986(
            value
          )}`
      )
      .join("&");

  const canonicalHeaders = (method === "PUT" ? "content-type:" + contentType + "\n" : "") + "host:" + host + "\n";

  const canonicalRequest = [
    method,
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");

  const canonicalRequestHash =
    await sha256Hex(
      canonicalRequest
    );

  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    canonicalRequestHash,
  ].join("\n");

  const dateKey =
    await hmac(
      new TextEncoder().encode(
        `AWS4${secretAccessKey}`
      ),
      dateStamp
    );

  const regionKey =
    await hmac(
      dateKey,
      region
    );

  const serviceKey =
    await hmac(
      regionKey,
      service
    );

  const signingKey =
    await hmac(
      serviceKey,
      "aws4_request"
    );

  const signature =
    bytesToHex(
      await hmac(
        signingKey,
        stringToSign
      )
    );

  const finalQueryString =
    Object.entries({
      ...queryParameters,

      "X-Amz-Signature":
        signature,
    })
      .map(
        (
          [key, value]
        ) =>
          `${encodeRfc3986(
            key
          )}=${encodeRfc3986(
            value
          )}`
      )
      .join("&");

  return (
    `https://${host}` +
    `${canonicalUri}?` +
    finalQueryString
  );
}

async function sha256Hex(
  value
) {
  const data =
    new TextEncoder().encode(
      value
    );

  const digest =
    await crypto.subtle.digest(
      "SHA-256",
      data
    );

  return bytesToHex(
    digest
  );
}

async function hmac(
  keyBytes,
  value
) {
  const cryptoKey =
    await crypto.subtle.importKey(
      "raw",
      keyBytes,
      {
        name: "HMAC",
        hash: "SHA-256",
      },
      false,
      ["sign"]
    );

  const signature =
    await crypto.subtle.sign(
      "HMAC",
      cryptoKey,
      new TextEncoder().encode(
        value
      )
    );

  return new Uint8Array(
    signature
  );
}

function bytesToHex(
  buffer
) {
  return Array.from(
    new Uint8Array(
      buffer
    )
  )
    .map((byte) =>
      byte
        .toString(16)
        .padStart(
          2,
          "0"
        )
    )
    .join("");
}

function encodeRfc3986(
  value
) {
  return encodeURIComponent(
    value
  ).replace(
    /[!'()*]/g,
    (character) =>
      `%${character
        .charCodeAt(0)
        .toString(16)
        .toUpperCase()}`
  );
}

function toAmzDate(
  date
) {
  return date
    .toISOString()
    .replace(
      /[:-]|\.\d{3}/g,
      ""
    );
}

async function readJson(request) {
  try {
    const length = Number(request.headers.get("Content-Length"));
    if (length > 65536) throw new HttpError(413, "入力が長すぎます。");
    const raw = await request.text();
    if (raw.length > 65536) throw new HttpError(413, "入力が長すぎます。");
    const result = JSON.parse(raw);
    if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error("Expected object");
    return result;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "入力形式を確認してください。");
  }
}
