// 依頼フォーム（X依頼テンプレートのコピー、R2アップロード、Turnstile、依頼登録・通知）
// 旧トップページ（main: 2c8e739）の処理をそのまま移したもの。要素の id は変えていない。
import { apiResult, audioError, contactError } from "./requestValidation.js";

const copyButton = document.getElementById("copyTemplateButton");
const templateText = document.getElementById("xTemplateText");
const copyMessage = document.getElementById("copyTemplateMessage");

if (copyButton && templateText && copyMessage) {
  copyButton.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(templateText.innerText);
      copyButton.textContent = "コピーしました";
      copyMessage.textContent =
        "テンプレートをコピーしました。DMにそのまま貼り付けできます。";

      setTimeout(() => {
        copyButton.textContent = "テンプレートをコピー";
        copyMessage.textContent =
          "コピーしてそのままDMでお送りください。";
      }, 2000);
    } catch (error) {
      copyMessage.textContent =
        "コピーに失敗しました。手動でコピーしてください。";
    }
  });
}


const R2_UPLOAD_API =
  "https://mix-upload-api.kemurina1011.workers.dev";

const MAX_UPLOAD_FILES = 10;
const MAX_SINGLE_FILE_SIZE = 1024 * 1024 * 1024;
const MAX_TOTAL_FILE_SIZE = 3 * 1024 * 1024 * 1024;
const ALLOWED_UPLOAD_EXTENSIONS = new Set([
  "wav",
  "mp3",
  "flac",
  "aif",
  "aiff",
  "zip",
]);

const mixRequestForm = document.getElementById("mixRequestForm");
const r2FilesInput = document.getElementById("r2Files");
const uploadFilesButton = document.getElementById("uploadFilesButton");
const submitRequestButton = document.getElementById("submitRequestButton");
const uploadSummary = document.getElementById("uploadSummary");
const uploadFileList = document.getElementById("uploadFileList");
const uploadMessage = document.getElementById("uploadMessage");
const uploadDropZone = document.getElementById("uploadDropZone");

const requestIdField = document.getElementById("requestIdField");
const uploadedFilesJsonField = document.getElementById("uploadedFilesJsonField");
const uploadedFileNamesField = document.getElementById("uploadedFileNamesField");
const uploadedObjectKeysField = document.getElementById("uploadedObjectKeysField");
const uploadedTotalBytesField = document.getElementById("uploadedTotalBytesField");
const uploadStatusField = document.getElementById("uploadStatusField");
const emailInput = document.getElementById("email");
const xAccountInput = document.getElementById("x_account");

const turnstileStatus =
  document.getElementById("turnstileStatus");
const turnstileContainer = document.getElementById("requestTurnstile");

let selectedUploadFiles = [];
let uploadedFileRecords = [];
let uploadCompleted = false;
let uploadInProgress = false;
let sending = false;
let submission = null;
let completed = false;

let requestId = "";
let formSessionToken = "";
let formSessionExpiresAt = 0;
let turnstileRequestInProgress = false;
let turnstileWidgetId = null;
let turnstileNeedsReset = false;

const hasValidFormSession = () =>
  Boolean(
    formSessionToken &&
      requestId &&
      Date.now() < formSessionExpiresAt * 1000
  );

const setTurnstileStatus = (message, type = "") => {
  if (!turnstileStatus) return;

  turnstileStatus.textContent = message;
  turnstileStatus.className = "turnstile-status";

  if (type) {
    turnstileStatus.classList.add(type);
  }
};

const sessionMessage = "セキュリティ確認を完了してから、もう一度お試しください。入力とアップロード済みの音源はこの画面に残ります。";

const promptSessionRenewal = () => {
  if (turnstileWidgetId && !turnstileRequestInProgress &&
      (turnstileNeedsReset || (formSessionToken && !hasValidFormSession()))) {
    turnstileNeedsReset = false;
    window.turnstile?.reset(turnstileWidgetId);
  }
};

const formatBytes = (bytes) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";

  const units = ["B", "KB", "MB", "GB"];
  const unitIndex = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1
  );

  const value = bytes / 1024 ** unitIndex;
  const digits = unitIndex >= 2 ? 2 : 0;

  return `${value.toFixed(digits)} ${units[unitIndex]}`;
};

const getFileExtension = (fileName) => {
  const index = fileName.lastIndexOf(".");
  return index === -1
    ? ""
    : fileName.slice(index + 1).toLowerCase();
};

const setUploadMessage = (message, type = "") => {
  if (!uploadMessage) return;

  uploadMessage.textContent = message;
  uploadMessage.className = "upload-message";

  if (message) {
    uploadMessage.classList.add("is-visible");

    if (type) {
      uploadMessage.classList.add(type);
    }
  }
};

const resetUploadMetadata = () => {
  uploadedFileRecords = [];
  uploadCompleted = false;

  if (uploadedFilesJsonField) uploadedFilesJsonField.value = "";
  if (uploadedFileNamesField) uploadedFileNamesField.value = "";
  if (uploadedObjectKeysField) uploadedObjectKeysField.value = "";
  if (uploadedTotalBytesField) uploadedTotalBytesField.value = "";
  if (uploadStatusField) uploadStatusField.value = "selected";
};

const updateSubmitAvailability = () => {
  if (submitRequestButton) {
    submitRequestButton.disabled = sending || uploadInProgress || completed;
  }
};

const validateSelectedFiles = (files) => {
  if (files.length > MAX_UPLOAD_FILES) {
    throw new Error(
      `選択できるファイルは最大${MAX_UPLOAD_FILES}個です。`
    );
  }

  let totalSize = 0;

  for (const file of files) {
    const extension = getFileExtension(file.name);

    if (!ALLOWED_UPLOAD_EXTENSIONS.has(extension)) {
      throw new Error(
        `${file.name}は対応していない形式です。`
      );
    }

    if (file.size <= 0) {
      throw new Error(
        `${file.name}の容量を確認できません。`
      );
    }

    if (file.size > MAX_SINGLE_FILE_SIZE) {
      throw new Error(
        `${file.name}は1GBを超えています。`
      );
    }

    totalSize += file.size;
  }

  if (totalSize > MAX_TOTAL_FILE_SIZE) {
    throw new Error(
      "選択したファイルの合計容量が3GBを超えています。"
    );
  }

  return totalSize;
};

const renderSelectedFiles = () => {
  if (!uploadFileList || !uploadSummary) return;

  uploadFileList.innerHTML = "";

  if (selectedUploadFiles.length === 0) {
    uploadSummary.textContent =
      "ファイルはまだ選択されていません。";
    return;
  }

  const totalSize = selectedUploadFiles.reduce(
    (sum, file) => sum + file.size,
    0
  );

  uploadSummary.textContent =
    `${selectedUploadFiles.length}ファイル・合計${formatBytes(totalSize)}`;

  selectedUploadFiles.forEach((file, index) => {
    const item = document.createElement("div");
    item.className = "upload-file-item";
    item.dataset.uploadIndex = String(index);

    item.innerHTML = `
      <div class="upload-file-row">
        <span class="upload-file-name"></span>
        <span class="upload-file-size"></span>
      </div>
      <div class="upload-progress-track" aria-hidden="true">
        <div class="upload-progress-bar"></div>
      </div>
      <div class="upload-file-row" style="margin-top: 8px;">
        <span class="upload-file-state">アップロード待ち</span>
      </div>
    `;

    const nameElement = item.querySelector(".upload-file-name");
    const sizeElement = item.querySelector(".upload-file-size");

    if (nameElement) nameElement.textContent = file.name;
    if (sizeElement) sizeElement.textContent = formatBytes(file.size);

    uploadFileList.appendChild(item);
  });
};

const updateFileProgress = (index, percent, stateText) => {
  const item = uploadFileList?.querySelector(
    `[data-upload-index="${index}"]`
  );

  if (!item) return;

  const progressBar = item.querySelector(".upload-progress-bar");
  const state = item.querySelector(".upload-file-state");

  if (progressBar) {
    progressBar.style.width =
      `${Math.max(0, Math.min(100, percent))}%`;
  }

  if (state && stateText) {
    state.textContent = stateText;
  }
};

const requestPresignedUrl = async (file, name, songTitle) => {
  if (!hasValidFormSession()) {
    promptSessionRenewal();
    throw new Error(sessionMessage);
  }
  const contentType =
    file.type || "application/octet-stream";

  const response = await fetch(
    `${R2_UPLOAD_API}/presign`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${formSessionToken}`,
      },
      body: JSON.stringify({
        requestId,
        fileName: file.name,
        clientName: name,
        songTitle,
        fileSize: file.size,
        contentType,
      }),
    }
  );

  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.uploadUrl || !data.objectKey) {
    throw new Error(
      data?.error || "アップロードURLの発行に失敗しました。"
    );
  }

  return {
    ...data,
    contentType,
  };
};

const uploadFileWithProgress = (
  file,
  uploadUrl,
  contentType,
  index
) =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();

    xhr.open("PUT", uploadUrl);
    xhr.setRequestHeader("Content-Type", contentType);

    xhr.upload.addEventListener("progress", (event) => {
      if (!event.lengthComputable) return;

      const percent = Math.round(
        (event.loaded / event.total) * 100
      );

      updateFileProgress(
        index,
        percent,
        `アップロード中 ${percent}%`
      );
    });

    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        updateFileProgress(index, 100, "アップロード完了");
        resolve();
        return;
      }

      reject(
        new Error(
          `R2アップロードに失敗しました（${xhr.status}）。`
        )
      );
    });

    xhr.addEventListener("error", () => {
      reject(
        new Error(
          "通信エラーによりアップロードできませんでした。"
        )
      );
    });

    xhr.addEventListener("abort", () => {
      reject(
        new Error("アップロードが中断されました。")
      );
    });

    xhr.send(file);
  });

const applySelectedFiles = (files) => {
  if (uploadInProgress || sending || submission?.registered) return;
  try {
    validateSelectedFiles(files);

    selectedUploadFiles = files;
    resetUploadMetadata();
    renderSelectedFiles();
    setUploadMessage("");

    if (uploadFilesButton) {
      uploadFilesButton.disabled =
        selectedUploadFiles.length === 0;
    }

    updateSubmitAvailability();
  } catch (error) {
    selectedUploadFiles = [];
    resetUploadMetadata();
    renderSelectedFiles();

    if (r2FilesInput) {
      r2FilesInput.value = "";
    }

    if (uploadFilesButton) {
      uploadFilesButton.disabled = true;
    }

    if (uploadStatusField) {
      uploadStatusField.value = "validation_error";
    }

    setUploadMessage(
      error instanceof Error
        ? error.message
        : "ファイルを確認できませんでした。",
      "error"
    );

    updateSubmitAvailability();
  }
};

if (r2FilesInput) {
  r2FilesInput.addEventListener("change", () => {
    const files = Array.from(r2FilesInput.files || []);
    applySelectedFiles(files);
  });
}

if (uploadDropZone && r2FilesInput) {
  const preventDragDefaults = (event) => {
    event.preventDefault();
    event.stopPropagation();
  };

  ["dragenter", "dragover"].forEach((eventName) => {
    uploadDropZone.addEventListener(eventName, (event) => {
      preventDragDefaults(event);
      uploadDropZone.classList.add("is-dragover");
    });
  });

  ["dragleave", "drop"].forEach((eventName) => {
    uploadDropZone.addEventListener(eventName, (event) => {
      preventDragDefaults(event);
      uploadDropZone.classList.remove("is-dragover");
    });
  });

  uploadDropZone.addEventListener("drop", (event) => {
    const files = Array.from(event.dataTransfer?.files || []);
    applySelectedFiles(files);
  });

  uploadDropZone.addEventListener("click", () => {
    if (!r2FilesInput.disabled) {
      r2FilesInput.click();
    }
  });

  uploadDropZone.addEventListener("keydown", (event) => {
    if (
      (event.key === "Enter" || event.key === " ") &&
      !r2FilesInput.disabled
    ) {
      event.preventDefault();
      r2FilesInput.click();
    }
  });
}

if (uploadFilesButton) {
  uploadFilesButton.addEventListener("click", async () => {
    if (
      uploadInProgress || sending || submission?.registered ||
      selectedUploadFiles.length === 0
    ) {
      return;
    }

    if (!hasValidFormSession()) {
      promptSessionRenewal();
      setUploadMessage(sessionMessage, "error");
      return;
    }

    const activityInput = document.getElementById("name");
    if (!getFormValue("name")) {
      setUploadMessage("先にお名前・活動名を入力してください。", "error");
      activityInput?.focus();
      return;
    }
    const name = getFormValue("name");
    const songTitle = getFormValue("song_title");

    try {
      validateSelectedFiles(selectedUploadFiles);

      uploadInProgress = true;
      uploadCompleted = false;

      uploadFilesButton.disabled = true;

      if (r2FilesInput) {
        r2FilesInput.disabled = true;
      }

      if (uploadStatusField) {
        uploadStatusField.value = "uploading";
      }

      setUploadMessage(
        "アップロードを開始しました。この画面を閉じずにお待ちください。"
      );

      updateSubmitAvailability();

      for (
        let index = uploadedFileRecords.length;
        index < selectedUploadFiles.length;
        index += 1
      ) {
        const file = selectedUploadFiles[index];

        updateFileProgress(
          index,
          0,
          "アップロード準備中"
        );

        const presignData =
          await requestPresignedUrl(file, name, songTitle);

        await uploadFileWithProgress(
          file,
          presignData.uploadUrl,
          presignData.contentType,
          index
        );

        uploadedFileRecords.push({
          originalFileName: file.name,
          fileSize: file.size,
          contentType: presignData.contentType,
          objectKey: presignData.objectKey,
        });
      }

      const totalBytes = uploadedFileRecords.reduce(
        (sum, file) => sum + file.fileSize,
        0
      );

      if (uploadedFilesJsonField) {
        uploadedFilesJsonField.value =
          JSON.stringify(uploadedFileRecords);
      }

      if (uploadedFileNamesField) {
        uploadedFileNamesField.value =
          uploadedFileRecords
            .map((file) => file.originalFileName)
            .join(" / ");
      }

      if (uploadedObjectKeysField) {
        uploadedObjectKeysField.value =
          uploadedFileRecords
            .map((file) => file.objectKey)
            .join("\n");
      }

      if (uploadedTotalBytesField) {
        uploadedTotalBytesField.value =
          String(totalBytes);
      }

      if (uploadStatusField) {
        uploadStatusField.value = "completed";
      }

      uploadCompleted = true;

      setUploadMessage(
        `${uploadedFileRecords.length}ファイルのアップロードが完了しました。続けて依頼内容を送信してください。`,
        "success"
      );
    } catch (error) {
      uploadCompleted = false;

      if (uploadStatusField) {
        uploadStatusField.value = "failed";
      }

      setUploadMessage(
        error instanceof Error
          ? error.message
          : "ファイルのアップロードに失敗しました。",
        "error"
      );

      selectedUploadFiles.forEach((_, index) => {
        if (index < uploadedFileRecords.length) return;
        const item = uploadFileList?.querySelector(
          `[data-upload-index="${index}"]`
        );

        const state =
          item?.querySelector(".upload-file-state");

        if (
          state &&
          state.textContent !== "アップロード完了"
        ) {
          state.textContent = "未完了";
        }
      });
    } finally {
      uploadInProgress = false;

      if (r2FilesInput) {
        r2FilesInput.disabled = false;
      }

      if (uploadFilesButton) {
        uploadFilesButton.disabled =
          selectedUploadFiles.length === 0 || uploadCompleted;
      }

      updateSubmitAvailability();
    }
  });
}

const basinSuccess = document.getElementById("mix-form-success");
const basinError = document.getElementById("mix-form-error");

const setFormStatus = (type, message) => {
  const target =
    type === "success" ? basinSuccess : basinError;
  const other =
    type === "success" ? basinError : basinSuccess;

  if (other) {
    other.classList.remove("is-visible");
  }

  if (target) {
    target.textContent = message;
    target.classList.add("is-visible");
    target.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }
};

const getFormValue = (name) => {
  const field = mixRequestForm?.elements.namedItem(name);
  return field instanceof HTMLInputElement || field instanceof HTMLSelectElement ||
    field instanceof HTMLTextAreaElement ? field.value.trim() : "";
};

function validateContactMethod() {
  const message = contactError(getFormValue("email"), getFormValue("x_account"));
  emailInput?.setCustomValidity(message);
  xAccountInput?.setCustomValidity("");
  return message;
}

[emailInput, xAccountInput].forEach(field => field?.addEventListener("input", validateContactMethod));

function snapshotSubmission() {
  return {
    registered: false,
    notification: new FormData(mixRequestForm),
    project: {
      requestId,
      clientName: getFormValue("name"),
      email: getFormValue("email"),
      xAccount: getFormValue("x_account"),
      songTitle: getFormValue("song_title"),
      requestType: getFormValue("request_type"),
      paymentMethod: getFormValue("payment_method"),
      discount: getFormValue("discount"),
      deadline: getFormValue("deadline"),
      keyChange: getFormValue("key_change"),
      originalUrl: getFormValue("original_url"),
      referenceUrl: getFormValue("reference_url"),
      externalAudioUrl: getFormValue("audio_url"),
      message: getFormValue("message"),
      uploadedFiles: uploadedFileRecords.slice(),
    },
  };
}

const lockFormFields = locked => {
  mixRequestForm?.querySelectorAll(".form-grid input, .form-grid select, .form-grid textarea, #uploadFilesButton")
    .forEach(field => { field.disabled = locked; });
  if (!locked && uploadFilesButton) {
    uploadFilesButton.disabled = !selectedUploadFiles.length || uploadCompleted;
  }
};

mixRequestForm?.addEventListener("submit", async event => {
  event.preventDefault();
  if (sending || uploadInProgress || completed) return;

  if (!submission?.registered) {
    const contact = validateContactMethod();
    if (!mixRequestForm.reportValidity()) {
      if (contact) setFormStatus("error", contact);
      return;
    }
    const audio = audioError(getFormValue("audio_url"), selectedUploadFiles.length, uploadedFileRecords.length);
    if (audio) {
      setFormStatus("error", audio);
      return;
    }
    if (!hasValidFormSession()) {
      promptSessionRenewal();
      setFormStatus("error", sessionMessage);
      return;
    }
    submission = snapshotSubmission();
  }

  sending = true;
  updateSubmitAvailability();
  lockFormFields(true);
  basinSuccess?.classList.remove("is-visible");
  basinError?.classList.remove("is-visible");

  try {
    if (!submission.registered) {
      submitRequestButton.textContent = "依頼を登録中…";
      const response = await fetch(R2_UPLOAD_API + "/submit-project", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + formSessionToken },
        signal: AbortSignal.timeout(25000),
        body: JSON.stringify(submission.project),
      });
      const result = await apiResult(response, "依頼を登録できませんでした。時間をおいてお試しください。");
      if (result.requestId !== submission.project.requestId) throw new Error("受付番号を確認できませんでした。");
      submission.registered = true;
    }

    submitRequestButton.textContent = "通知を送信中…";
    const response = await fetch(mixRequestForm.action, {
      method: "POST",
      body: submission.notification,
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.success === false || result?.error) {
      throw new Error("受付通知に失敗しました。");
    }
    completed = true;
    submitRequestButton.textContent = "送信完了";
    setFormStatus("success", "依頼を送信しました。内容を確認のうえ、折り返しご連絡いたします。");
  } catch (error) {
    if (submission.registered) {
      submitRequestButton.textContent = "受付通知を再試行";
      setFormStatus("error", "依頼と音源は登録済みです。受付通知だけ完了していません。この画面から通知を再試行できます。");
    } else {
      lockFormFields(false);
      submitRequestButton.textContent = "この内容で依頼する";
      const message = error instanceof Error && !["TypeError", "TimeoutError", "AbortError"].includes(error.name)
        ? error.message
        : "依頼の登録を確認できませんでした。通信状況を確認して再試行してください。音源の再アップロードは不要です。";
      setFormStatus("error", message);
    }
  } finally {
    sending = false;
    updateSubmitAvailability();
  }
});

const verifyTurnstile = async turnstileToken => {
  if (turnstileRequestInProgress || hasValidFormSession()) return;
  turnstileRequestInProgress = true;
  turnstileNeedsReset = false;
  setTurnstileStatus("セキュリティ確認を検証しています…");
  try {
    const response = await fetch(R2_UPLOAD_API + "/create-form-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({ turnstileToken, previousSessionToken: formSessionToken || undefined }),
    });
    const data = await apiResult(response, "セキュリティ確認に失敗しました。");
    if (!data.requestId || !data.sessionToken || !Number.isFinite(data.expiresAt) ||
        (requestId && data.requestId !== requestId)) {
      throw new Error("受付番号を引き継げませんでした。アップロード済みの音源がある場合は、ページを閉じる前にXからご連絡ください。");
    }
    requestId = data.requestId;
    formSessionToken = data.sessionToken;
    formSessionExpiresAt = data.expiresAt;
    if (requestIdField) requestIdField.value = requestId;
    setTurnstileStatus("セキュリティ確認が完了しました。", "success");
  } catch (error) {
    turnstileNeedsReset = true;
    setTurnstileStatus(error instanceof Error ? error.message : sessionMessage, "error");
  } finally {
    turnstileRequestInProgress = false;
    updateSubmitAvailability();
  }
};

const showTurnstileError = () => {
  if (!hasValidFormSession()) setTurnstileStatus("セキュリティ確認を読み込めませんでした。通信環境をご確認ください。", "error");
};

updateSubmitAvailability();
if (turnstileContainer) {
  window.initializeRequestTurnstile = () => {
    try {
      turnstileWidgetId = window.turnstile.render(turnstileContainer, {
        sitekey: turnstileContainer.dataset.sitekey,
        action: "mix_request",
        theme: "dark",
        "response-field": false,
        callback: verifyTurnstile,
        "expired-callback": () => {
          if (!hasValidFormSession()) setTurnstileStatus(sessionMessage, "error");
        },
        "error-callback": showTurnstileError,
      });
      if (!turnstileWidgetId) showTurnstileError();
    } catch {
      showTurnstileError();
    }
  };
  const turnstileScript = document.createElement("script");
  turnstileScript.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=initializeRequestTurnstile";
  turnstileScript.addEventListener("error", showTurnstileError, { once: true });
  document.head.append(turnstileScript);
}
