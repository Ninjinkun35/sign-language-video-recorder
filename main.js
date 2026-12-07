const $ = (id) => document.getElementById(id);
const words = [
  ["そうですね", "sou_desu_ne"],
  ["なるほど", "naruhodo"],
  ["いいですね", "ii_desu_ne"],
  ["そうなんですか", "sou_nan_desu_ka"],
  ["確かに", "tashika_ni"],
  ["分かる", "wakaru"],
  ["分からない", "wakaranai"],
  ["ありがとうございます", "arigatou"],
  ["お疲れ様です", "otsukare"],
  ["よろしくお願いします", "yoroshiku"],
  ["その他の動作", "unknown"],
];

for (const [name, id] of words) {
  $("word").add(new Option(name, id));
}

const now = new Date();
$("date").value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

let root, stream, rec, phase = "idle", reviewURL, pending;
const mime = [
  "video/mp4;codecs=avc1.42001f",
  "video/mp4",
].find((type) => window.MediaRecorder?.isTypeSupported(type));

function status(text) {
  $("status").textContent = text;
}

function sync() {
  const busy = phase !== "idle";
  $("settings").disabled = busy;

  for (const id of ["folder", "camera", "device"]) {
    $(id).disabled = busy;
  }

  $("start").disabled =
    busy ||
    !root ||
    !stream?.getVideoTracks().some((track) => track.readyState === "live") ||
    !mime;
  $("stop").disabled = phase !== "recording";
  $("meta").disabled = busy || !root;
}

function token(value) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(value)) {
    throw Error("ID・動作名は英数字、ハイフン、アンダースコアで入力してください");
  }

  return value;
}

function config() {
  const signer = token($("signer").value.trim());
  const session = token($("session").value.trim());
  const word = $("word").value;
  const label =
    word === "unknown"
      ? `unknown-${token($("unknown").value.trim())}`
      : word;
  const number = Number($("take").value);
  const pre = Number($("pre").value);
  const post = Number($("post").value);

  if (
    !Number.isInteger(number) ||
    number < 1 ||
    number > 9999 ||
    ![pre, post].every(
      (value) => Number.isFinite(value) && value >= 0 && value <= 60,
    )
  ) {
    throw Error("動画番号・待機時間を確認してください");
  }

  return {
    signer,
    session,
    word,
    filename: `${signer}_${session}_${label}_${String(number).padStart(2, "0")}.mp4`,
    pre,
    post,
    date: $("date").value,
    place: $("place").value,
    equipment: $("equipment").value,
  };
}

function update() {
  $("unknownLabel").hidden = $("word").value !== "unknown";
  $("target").textContent = $("word").selectedOptions[0].text;

  try {
    const configData = config();
    $("path").textContent = `${configData.signer}/${configData.session}/${configData.word}/${configData.filename}`;
  } catch (error) {
    $("path").textContent = error.message;
  }
}

$("settings").addEventListener("input", update);
update();
sync();

async function exists(dir, name) {
  try {
    await dir.getFileHandle(name);
    return true;
  } catch (error) {
    if (error.name === "NotFoundError") {
      return false;
    }

    throw error;
  }
}

async function write(dir, name, data) {
  if (await exists(dir, name)) {
    throw Error("既存ファイルがあります: " + name);
  }

  const file = await dir.getFileHandle(name, { create: true });
  const writer = await file.createWritable();
  await writer.write(data);
  await writer.close();
}

async function metadata(configData) {
  const signerDir = await root.getDirectoryHandle(configData.signer, {
    create: true,
  });
  const sessionDir = await signerDir.getDirectoryHandle(configData.session, {
    create: true,
  });

  if (!(await exists(signerDir, "signer_info.txt"))) {
    await write(
      signerDir,
      "signer_info.txt",
      `撮影者ID: ${configData.signer}\n備考: \n`,
    );
  }

  if (!(await exists(sessionDir, "session_info.txt"))) {
    await write(
      sessionDir,
      "session_info.txt",
      `セッションID: ${configData.session}\n撮影日: ${configData.date}\n撮影場所: ${configData.place}\n機材ID: ${configData.equipment}\n使用PC: \n背景: \n照明条件: \n備考: \n`,
    );
  }

  return sessionDir;
}

$("folder").onclick = async () => {
  try {
    if (!window.showDirectoryPicker) {
      throw Error("ChromeまたはEdgeでlocalhostから開いてください");
    }

    root = await showDirectoryPicker({ mode: "readwrite" });
    status("保存先: " + root.name);
  } catch (error) {
    status(error.message);
  }

  sync();
};

async function camera() {
  try {
    stream?.getTracks().forEach((track) => track.stop());

    const width = Number($("resolution").value);
    const deviceId = $("device").value;
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        width: { ideal: width },
        height: { ideal: (width * 9) / 16 },
        frameRate: { ideal: 30 },
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      },
    });

    $("preview").srcObject = stream;
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter(
      (device) => device.kind === "videoinput",
    );
    $("device").replaceChildren(
      ...devices.map(
        (device, index) =>
          new Option(device.label || `カメラ ${index + 1}`, device.deviceId),
      ),
    );
    $("device").value = stream.getVideoTracks()[0].getSettings().deviceId;

    const settings = stream.getVideoTracks()[0].getSettings();
    status(
      mime
        ? `準備完了 ${settings.width}×${settings.height} / ${settings.frameRate}fps`
        : "このブラウザはMP4録画非対応です",
    );
  } catch (error) {
    status(error.message);
  }

  sync();
}

$("camera").onclick = camera;
$("device").onchange = camera;
$("resolution").onchange = () => {
  if (stream) {
    camera();
  }
};

$("meta").onclick = async () => {
  phase = "busy";
  sync();

  try {
    await metadata(config());
    status("メモ作成済み（既存メモは保持）");
  } catch (error) {
    status(error.message);
  } finally {
    phase = "idle";
    sync();
  }
};

async function countdown(seconds, label) {
  const end = performance.now() + seconds * 1000;

  while (performance.now() < end) {
    status(`${label} ${Math.ceil((end - performance.now()) / 1000)} 秒`);
    await new Promise((resolve) =>
      setTimeout(
        resolve,
        Math.min(100, Math.max(0, end - performance.now())),
      ),
    );
  }
}

$("start").onclick = async () => {
  phase = "busy";
  sync();

  try {
    const configData = config();
    const sessionDir = await metadata(configData);
    const dir = await sessionDir.getDirectoryHandle(configData.word, {
      create: true,
    });

    if (await exists(dir, configData.filename)) {
      throw Error("同名動画があります。動画番号を変更してください");
    }

    const chunks = [];
    rec = new MediaRecorder(stream, { mimeType: mime });
    rec.ondataavailable = (event) => {
      if (event.data.size) {
        chunks.push(event.data);
      }
    };

    let failed = false;
    rec.onerror = (event) => {
      failed = true;
      status("録画エラー: " + event.error.message);
    };

    rec.onstop = async () => {
      phase = "busy";
      sync();

      try {
        if (failed || !chunks.length) {
          throw Error("録画に失敗しました");
        }

        const blob = new Blob(chunks, { type: rec.mimeType });
        pending = blob;

        if (reviewURL) {
          URL.revokeObjectURL(reviewURL);
        }

        reviewURL = URL.createObjectURL(blob);
        $("review").src = reviewURL;
        $("review").hidden = false;
        await write(dir, configData.filename, blob);
        pending = null;
        status("保存完了: " + configData.filename);
      } catch (error) {
        status(error.message + "（動画があれば下のプレビューから保存可能）");
      } finally {
        phase = "idle";
        sync();
      }
    };

    rec.post = configData.post;
    await countdown(configData.pre, "録画開始まで");
    rec.start();
    phase = "recording";
    status("● 録画中");
    sync();
  } catch (error) {
    status(error.message);
    phase = "idle";
    sync();
  }
};

$("stop").onclick = async () => {
  phase = "busy";
  sync();
  await countdown(rec.post, "● 録画終了まで");

  if (rec.state === "recording") {
    rec.stop();
  }
};
