(() => {
  "use strict";

  const accepted = new Set(["wav", "mp3", "m4a", "ogg"]);
  const input = document.getElementById("audioFile");
  const dropZone = document.getElementById("dropZone");
  const maxUploadMb = Number(input.dataset.maxUploadMb) || 50;
  const maxUploadBytes = maxUploadMb * 1024 * 1024;
  const fileInfo = document.getElementById("fileInfo");
  const analysisStatus = document.getElementById("analysisStatus");
  const results = document.getElementById("results");
  const predictionEmpty = document.getElementById("predictionEmpty");
  const predictionCard = document.getElementById("predictionCard");
  const sessionsStatus = document.getElementById("sessionsStatus");
  const refreshButton = document.getElementById("refreshSessions");
  const exportButton = document.getElementById("exportCsv");
  let selectedFile = null;
  let sessionRows = [];
  let sortKey = null;
  let sortAscending = true;
  let lastPlots = [];
  let resizeTimer;
  let analysisRequest = 0;

  const tiers = {
    low: {label: "Low", native: "Manubo", style: "low", icon: "✓", explanation: "Voice patterns show relatively steady energy across the analyzed segments."},
    moderate: {label: "Moderate", native: "Kasarangan", style: "moderate", icon: "!", explanation: "Some noticeable slowing or energy dips appear in parts of the recording."},
    high: {label: "High", native: "Mataas", style: "high", icon: "↑", explanation: "More noticeable slowing and energy drops appear in later segments."}
  };

  function setStatus(element, message, type = "info", retry) {
    element.replaceChildren();
    element.className = `status-box${type === "error" ? " status-error" : type === "success" ? " status-success" : ""}`;
    const text = document.createElement("span");
    text.textContent = message;
    element.append(text);
    if (retry) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button button-secondary";
      button.textContent = "Retry";
      button.addEventListener("click", retry);
      element.append(button);
    }
    element.hidden = false;
  }

  async function fetchWithWake(url, options, onWait) {
    let lastError;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      try {
        const response = await fetch(url, options);
        if (response.status !== 502 && response.status !== 504) return response;
        lastError = new Error(`Server returned ${response.status}`);
      } catch (error) {
        lastError = error;
      }
      if (attempt === 5) break;
      onWait(attempt + 1);
      await new Promise(resolve => setTimeout(resolve, 10000));
    }
    throw new Error(`The server did not respond. It may be waking from sleep; this can take up to a minute. Please retry. ${lastError?.message || ""}`);
  }

  async function readJson(response) {
    try {
      return await response.json();
    } catch (_) {
      throw new Error("The server returned an unexpected response. If it just woke up, wait a minute and try again.");
    }
  }

  async function errorMessage(response) {
    if (response.status === 413) return "This audio file is too large. Choose a shorter or smaller recording and try again.";
    let data;
    try {
      data = await response.json();
    } catch (_) {
      return "The server returned an unexpected response. If it just woke up, wait a minute and try again.";
    }
    const detail = data && data.detail;
    const detailText = value => {
      if (typeof value === "string") return value.trim();
      if (Array.isArray(value)) return value.map(item => {
        if (typeof item === "string") return item.trim();
        if (item && typeof item === "object") return String(item.msg || item.message || "").trim();
        return "";
      }).filter(Boolean).join("; ");
      if (value && typeof value === "object") {
        if (typeof value.msg === "string") return value.msg.trim();
        if (typeof value.message === "string") return value.message.trim();
        try { return JSON.stringify(value); } catch (_) { return ""; }
      }
      return "";
    };
    const message = detailText(detail);
    if (message) return message;
    if (response.status === 503 && new URL(response.url, window.location.href).pathname === "/api/predict") {
      return "The prediction model is not loaded yet. Please wait a moment and try again.";
    }
    return `The request could not be completed (${response.status}).`;
  }

  function supported(file) {
    return Boolean(file && accepted.has(file.name.split(".").pop().toLowerCase()));
  }

  function clearPlots() {
    if (window.Plotly) {
      lastPlots.forEach(id => {
        const node = document.getElementById(id);
        if (node && node.data) Plotly.purge(node);
      });
    }
    lastPlots = [];
  }

  function showFile(file) {
    analysisRequest += 1;
    selectedFile = file || null;
    results.hidden = true;
    predictionCard.hidden = true;
    predictionEmpty.hidden = true;
    analysisStatus.hidden = true;
    clearPlots();
    if (!file) {
      fileInfo.textContent = "";
      return;
    }
    if (!supported(file)) {
      selectedFile = null;
      input.value = "";
      fileInfo.textContent = "Unsupported file type. Choose a WAV, MP3, M4A, or OGG audio file.";
      fileInfo.className = "file-info field-error";
      return;
    }
    if (file.size > maxUploadBytes) {
      selectedFile = null;
      input.value = "";
      fileInfo.textContent = `File exceeds the ${maxUploadMb} MB upload limit.`;
      fileInfo.className = "file-info field-error";
      return;
    }
    fileInfo.className = "file-info";
    fileInfo.textContent = `${file.name} · ${(file.size / (1024 * 1024)).toFixed(2)} MB · Ready to analyze`;
    analyze();
  }

  function setAnalyzing(attempt) {
    const message = attempt
      ? `The server may be waking up. Retrying in 10 seconds (${attempt}/6); startup can take up to a minute.`
      : "Analyzing… Long recordings can take a while, especially if the server is waking up.";
    setStatus(analysisStatus, message);
    predictionEmpty.textContent = message;
    predictionEmpty.hidden = false;
    predictionCard.hidden = true;
    results.hidden = false;
  }

  async function analyze() {
    if (!selectedFile) return;
    const requestId = ++analysisRequest;
    const file = selectedFile;
    setAnalyzing(0);
    const form = new FormData();
    form.append("audio", file);
    try {
      const response = await fetchWithWake("/api/predict", {method: "POST", body: form}, setAnalyzing);
      if (requestId !== analysisRequest) return;
      if (!response.ok) throw new Error(await errorMessage(response));
      const data = await readJson(response);
      if (requestId !== analysisRequest) return;
      if (!window.Plotly) throw new Error("The chart library could not load. Check your internet connection and retry the analysis.");
      results.hidden = false;
      predictionEmpty.hidden = true;
      predictionCard.hidden = false;
      await renderPrediction(data);
      analysisStatus.hidden = true;
    } catch (error) {
      if (requestId !== analysisRequest) return;
      const message = error.message || "Analysis failed. Check your connection and try again.";
      predictionCard.hidden = true;
      predictionEmpty.textContent = message;
      predictionEmpty.hidden = false;
      results.hidden = false;
      setStatus(analysisStatus, message, "error", analyze);
      clearPlots();
    }
  }

  function numeric(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  function formatSeconds(value) {
    const seconds = numeric(value);
    const sign = seconds < 0 ? "−" : "";
    const whole = Math.floor(Math.abs(seconds));
    if (whole >= 60) return `${sign}${Math.floor(whole / 60)}m ${String(whole % 60).padStart(2, "0")}s`;
    return `${sign}${whole} s`;
  }

  function formatClock(value) {
    const seconds = numeric(value);
    const sign = seconds < 0 ? "−" : "";
    const whole = Math.floor(Math.abs(seconds));
    return `${sign}${String(Math.floor(whole / 60)).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}`;
  }

  function canonicalTier(value) {
    const key = String(value || "").toLowerCase().replace(/\s*fatigue$/, "").trim();
    if (!tiers[key]) throw new Error("The server returned an unknown fatigue tier. Please try again.");
    return tiers[key];
  }

  function appendConfidence(probabilities) {
    const root = document.getElementById("confidenceBars");
    root.replaceChildren();
    const rows = [
      ["Low fatigue", "low", "low"],
      ["Moderate fatigue", "moderate", "moderate"],
      ["High fatigue", "high", "high"]
    ];
    rows.forEach(([label, key, color]) => {
      const value = Math.max(0, Math.min(1, numeric(probabilities[key])));
      const row = document.createElement("div");
      row.className = "confidence-row";
      const title = document.createElement("span");
      title.className = "confidence-label";
      title.textContent = label;
      const track = document.createElement("div");
      track.className = "confidence-track";
      track.setAttribute("role", "meter");
      track.setAttribute("aria-label", `${label} probability`);
      track.setAttribute("aria-valuemin", "0");
      track.setAttribute("aria-valuemax", "100");
      track.setAttribute("aria-valuenow", String(Math.round(value * 100)));
      const fill = document.createElement("div");
      fill.className = `confidence-fill ${color}`;
      fill.style.width = `${value * 100}%`;
      track.append(fill);
      const percent = document.createElement("span");
      percent.className = "confidence-value";
      percent.textContent = `${(value * 100).toFixed(1)}%`;
      row.append(title, track, percent);
      root.append(row);
    });
  }

  function appendMetric(root, label, value) {
    const card = document.createElement("div");
    card.className = "stat-card";
    const name = document.createElement("span");
    name.textContent = label;
    const number = document.createElement("strong");
    number.textContent = value;
    card.append(name, number);
    root.append(card);
  }

  function renderStats(stats, peakWindow) {
    const root = document.getElementById("melStats");
    root.replaceChildren();
    const start = numeric(peakWindow.start_sec);
    const end = numeric(peakWindow.end_sec);
    appendMetric(root, "Average Vocal Energy (dB)", `${numeric(stats.mean_db).toFixed(1)} dB`);
    appendMetric(root, "Pause/Quiet Ratio (%)", `${numeric(stats.silent_frame_pct).toFixed(1)}%`);
    appendMetric(root, "Peak Segment Timestamp", `${formatClock(start)} – ${formatClock(end)}`);
  }

  function renderVerdict(data, tier) {
    const badge = document.getElementById("verdictBadge");
    badge.className = `prediction-badge tier-${tier.style}`;
    document.getElementById("verdictIcon").textContent = tier.icon;
    document.getElementById("verdictHeading").textContent = `${tier.label} / ${tier.native}`;
    document.getElementById("verdictConfidence").textContent = `${(numeric(data.confidence) * 100).toFixed(1)}% probability for this level`;
    document.getElementById("verdictInterpretation").textContent = tier.explanation;

    const probabilities = data.probabilities || {};
    appendConfidence(probabilities);
    const sorted = [numeric(probabilities.low), numeric(probabilities.moderate), numeric(probabilities.high)].sort((a, b) => b - a);
    document.getElementById("borderlineWarning").hidden = !(data.borderline_split === true || sorted[0] - sorted[1] <= 0.15);

    const count = Number(data.n_windows);
    const original = numeric(data.original_duration_sec);
    const sampled = numeric(data.sampled_total_sec, count * 15);
    document.getElementById("coverageLine").textContent = count === 1
      ? `Analyzed 1 segment of your ${formatSeconds(original)} recording.`
      : `Analyzed ${count} segments (${Math.round(sampled)} s total sampled) across your ${formatSeconds(original)} recording.`;

    const timestampNote = document.getElementById("timestampNote");
    if (data.timestamps_refer_to === "speech_only") {
      timestampNote.textContent = "Times shown refer to the speech-only audio after silence trimming.";
      timestampNote.hidden = false;
    } else {
      timestampNote.textContent = "Times shown refer to the original recording.";
      timestampNote.hidden = data.timestamps_refer_to !== "original_recording";
    }
  }

  function renderProgression(data) {
    const plot = document.getElementById("progressionPlot");
    const note = document.getElementById("progressionSingleNote");
    const windows = data.window_timeline;
    if (!Array.isArray(windows) || windows.length !== Number(data.n_windows)) {
      throw new Error("The server returned incomplete recording-segment data. Please retry the analysis.");
    }
    if (windows.length === 1) {
      plot.hidden = true;
      note.textContent = "This recording was analyzed as one 15-second segment, so there is no multi-segment progression to compare.";
      note.hidden = false;
      return null;
    }
    plot.hidden = false;
    note.hidden = true;
    const x = windows.map(item => (numeric(item.start_sec) + numeric(item.end_sec)) / 2);
    const y = windows.map(item => numeric(item.p_high) * 100);
    const peakIndex = Math.max(0, Math.min(windows.length - 1, Number(data.peak_window?.index) || 0));
    const line = {
      type: "scatter", mode: "lines+markers", x, y,
      line: {color: "#176b87", width: 3},
      marker: {color: "#176b87", size: 9},
      fill: "tozeroy", fillcolor: "rgba(23,107,135,.12)",
      name: "High-fatigue probability",
      customdata: windows.map(item => item.index + 1),
      hovertemplate: "Segment %{customdata}<br>Recording time: %{x:.1f} s<br>High-fatigue probability: %{y:.1f}%<extra></extra>"
    };
    const peak = {
      type: "scatter", mode: "markers", x: [x[peakIndex]], y: [y[peakIndex]],
      marker: {color: "#a52a2a", size: 14, symbol: "star"}, name: "Peak-fatigue segment",
      hovertemplate: "Peak-fatigue segment<br>Recording time: %{x:.1f} s<br>High-fatigue probability: %{y:.1f}%<extra></extra>"
    };
    const layout = {
      title: {text: "High-Fatigue Probability Across the Recording", font: {size: 17}},
      autosize: true, margin: {l: 62, r: 20, t: 52, b: 60},
      xaxis: {title: {text: "Recording time (mm:ss)"}, tickmode: "array", tickvals: x, ticktext: x.map(formatClock), automargin: true},
      yaxis: {title: {text: "High-fatigue probability (%)"}, range: [0, 100], ticksuffix: "%", automargin: true},
      legend: {orientation: "h", y: -0.28}, paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "#fff",
      font: {family: "system-ui, sans-serif", color: "#263f50"}
    };
    return Plotly.react(plot, [line, peak], layout, {responsive: true, displaylogo: false, modeBarButtonsToRemove: ["lasso2d", "select2d"]});
  }

  function renderMel(data) {
    const mel = data.mel_spectrogram_db;
    if (!Array.isArray(mel) || mel.length !== 128 || !Array.isArray(mel[0])) {
      throw new Error("The server returned an invalid Mel-spectrogram. Please retry the analysis.");
    }
    const peakWindow = data.peak_window || {start_sec: 0, end_sec: 15};
    const start = numeric(peakWindow.start_sec);
    const end = numeric(peakWindow.end_sec, start + 15);
    const segmentTitle = `Acoustic Fingerprint - Peak Segment (${formatClock(start)} - ${formatClock(end)})`;
    document.getElementById("peakSegmentLabel").textContent = `${formatClock(start)} – ${formatClock(end)}`;
    const x = Array.from({length: mel[0].length}, (_, i) => i * 15 / mel[0].length);
    const bins = Array.from({length: mel.length}, (_, i) => i + 1);
    const trace = {
      z: mel, x, y: bins, type: "heatmap", colorscale: "Viridis",
      hovertemplate: "Time: %{x:.2f} s<br>Mel bin: %{y}<br>Level: %{z:.1f} dB<extra></extra>",
      colorbar: {title: {text: "dB"}, thickness: 12}
    };
    const layout = {
      title: {text: segmentTitle, font: {size: 16}}, autosize: true,
      margin: {l: 76, r: 22, t: 52, b: 62},
      xaxis: {title: {text: "Time within 15 s segment (seconds)"}, automargin: true},
      yaxis: {title: {text: "Voice frequency / pitch (low bass to high harmonics)"}, automargin: true},
      paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "#fff", font: {family: "system-ui, sans-serif", color: "#263f50"}
    };
    renderStats(data.mel_stats || {}, peakWindow);
    return Plotly.react("melPlot", [trace], layout, {responsive: true, displaylogo: false, modeBarButtonsToRemove: ["lasso2d", "select2d"]});
  }

  function renderAttention(data) {
    const attention = data.temporal_attention || {};
    const weights = Array.isArray(attention.weights) ? attention.weights : [];
    if (weights.length !== 375) throw new Error("The server returned an invalid attention curve. Please retry the analysis.");
    const seconds = weights.map((_, i) => (i + 0.5) * 15 / weights.length);
    const peakTime = numeric(data.peak_attention_time_in_window_sec, numeric(attention.peak_timestamp_seconds));
    const peakWeight = numeric(attention.peak_weight, weights[Math.max(0, Math.min(weights.length - 1, Math.round(peakTime * weights.length / 15 - 0.5))) ]);
    const line = {
      type: "scatter", mode: "lines", x: seconds, y: weights,
      line: {color: "#176b87", width: 2.5}, fill: "tozeroy", fillcolor: "rgba(23,107,135,.12)",
      name: "AI focus weight", hovertemplate: "Time: %{x:.2f} s<br>AI focus weight: %{y:.4f}<extra></extra>"
    };
    const marker = {
      type: "scatter", mode: "markers", x: [peakTime], y: [peakWeight],
      marker: {color: "#a52a2a", size: 11, symbol: "diamond"}, name: "Peak focus",
      hovertemplate: "Peak focus: %{x:.2f} s<br>Weight: %{y:.4f}<extra></extra>"
    };
    const layout = {
      title: {text: "AI Attention Across the Peak 15-Second Segment", font: {size: 16}}, autosize: true,
      margin: {l: 62, r: 22, t: 50, b: 58},
      xaxis: {title: {text: "Time (seconds)"}, range: [0, 15], automargin: true},
      yaxis: {title: {text: "AI focus weight"}, automargin: true},
      shapes: [{type: "line", x0: peakTime, x1: peakTime, y0: 0, y1: 1, yref: "paper", line: {color: "#a52a2a", dash: "dot", width: 1.5}}],
      annotations: [{x: peakTime, y: 1, yref: "paper", text: `Peak ${peakTime.toFixed(1)} s`, showarrow: false, yshift: 9, bgcolor: "#fff", font: {color: "#762b27", size: 12}}],
      paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "#fff", font: {family: "system-ui, sans-serif", color: "#263f50"}
    };
    const peakRecordingTime = numeric(data.peak_attention_time_in_recording_sec, numeric(data.peak_window?.start_sec) + peakTime);
    document.getElementById("attentionExplanation").textContent = `Higher spikes show the exact moments the AI weighted most heavily to classify your fatigue, often where vocal pitch flattened, slowed, or trailed off. Peak focus occurred at ${peakTime.toFixed(1)}s of this segment (${formatClock(peakRecordingTime)} in the full audio).`;
    return Plotly.react("attentionPlot", [line, marker], layout, {responsive: true, displaylogo: false, modeBarButtonsToRemove: ["lasso2d", "select2d"]});
  }

  async function renderPrediction(data) {
    const tier = canonicalTier(data.predicted_class);
    renderVerdict(data, tier);
    const chartPromises = [renderProgression(data), renderMel(data), renderAttention(data)].filter(Boolean);
    await Promise.all(chartPromises);
    lastPlots = ["progressionPlot", "melPlot", "attentionPlot"];

    const tips = data.recovery_tips || {};
    const root = document.getElementById("tipsCard");
    root.replaceChildren();
    const card = document.createElement("div");
    card.className = "tip-card";
    const heading = document.createElement("h3");
    heading.textContent = String(tips.title_en || "Take a brief recovery break");
    const body = document.createElement("p");
    body.textContent = String(tips.body_en || "Pause briefly and return to demanding tasks at a comfortable pace.");
    card.append(heading, body);
    root.append(card);
  }

  function showInvalidFile() {
    analysisRequest += 1;
    selectedFile = null;
    input.value = "";
    results.hidden = true;
    analysisStatus.hidden = true;
    fileInfo.textContent = "Unsupported file type. Choose a WAV, MP3, M4A, or OGG audio file.";
    fileInfo.className = "file-info field-error";
  }

  input.addEventListener("change", () => showFile(input.files[0]));
  dropZone.addEventListener("dragover", event => { event.preventDefault(); dropZone.classList.add("is-dragging"); });
  dropZone.addEventListener("dragleave", () => dropZone.classList.remove("is-dragging"));
  dropZone.addEventListener("drop", event => {
    event.preventDefault();
    dropZone.classList.remove("is-dragging");
    const file = event.dataTransfer.files[0];
    if (!file) return;
    if (!supported(file)) { showInvalidFile(); return; }
    try {
      const transfer = new DataTransfer();
      transfer.items.add(file);
      input.files = transfer.files;
      showFile(file);
    } catch (_) {
      fileInfo.textContent = "Use Choose file to select this recording in your browser.";
      fileInfo.className = "file-info field-error";
    }
  });

  async function loadSessions() {
    refreshButton.disabled = true;
    sessionsStatus.classList.remove("field-error");
    sessionsStatus.textContent = "Loading saved sessions…";
    try {
      const response = await fetchWithWake("/api/sessions", {method: "GET"}, attempt => {
        sessionsStatus.textContent = `The server may be waking up. Retrying (${attempt}/6)…`;
      });
      if (!response.ok) throw new Error(await errorMessage(response));
      const rows = await readJson(response);
      if (!Array.isArray(rows)) throw new Error("The server returned an unexpected response. If it just woke up, wait a minute and try again.");
      sessionRows = rows;
      sortKey = null;
      renderSessionTable();
      sessionsStatus.classList.remove("field-error");
      sessionsStatus.textContent = `${sessionRows.length} saved session${sessionRows.length === 1 ? "" : "s"}.`;
    } catch (error) {
      sessionsStatus.textContent = `${error.message || "Could not load sessions."} Check the connection and retry.`;
      sessionsStatus.classList.add("field-error");
      renderSessionTable();
    } finally {
      refreshButton.disabled = false;
    }
  }

  function renderSessionTable() {
    const head = document.getElementById("sessionsHead");
    const body = document.getElementById("sessionsBody");
    head.replaceChildren();
    body.replaceChildren();
    if (!sessionRows.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 1;
      cell.textContent = "No participant sessions are saved yet.";
      row.append(cell);
      body.append(row);
      return;
    }
    const keys = Object.keys(sessionRows[0]);
    const headRow = document.createElement("tr");
    keys.forEach(key => {
      const cell = document.createElement("th");
      cell.scope = "col";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "sort-button";
      button.textContent = `${key}${sortKey === key ? (sortAscending ? " ↑" : " ↓") : " ↕"}`;
      button.setAttribute("aria-label", `Sort sessions by ${key}${sortKey === key ? (sortAscending ? ", ascending" : ", descending") : ""}`);
      button.addEventListener("click", () => {
        if (sortKey === key) sortAscending = !sortAscending;
        else { sortKey = key; sortAscending = true; }
        renderSessionTable();
      });
      cell.append(button);
      headRow.append(cell);
    });
    head.append(headRow);

    const rows = [...sessionRows];
    if (sortKey) rows.sort((a, b) => {
      const left = a[sortKey] == null ? "" : String(a[sortKey]);
      const right = b[sortKey] == null ? "" : String(b[sortKey]);
      return left.localeCompare(right, undefined, {numeric: true, sensitivity: "base"}) * (sortAscending ? 1 : -1);
    });
    rows.forEach(record => {
      const row = document.createElement("tr");
      keys.forEach(key => {
        const cell = document.createElement("td");
        cell.textContent = record[key] == null ? "" : String(record[key]);
        row.append(cell);
      });
      body.append(row);
    });
  }

  refreshButton.addEventListener("click", loadSessions);
  exportButton.addEventListener("click", async event => {
    event.preventDefault();
    sessionsStatus.classList.remove("field-error");
    exportButton.setAttribute("aria-busy", "true");
    exportButton.textContent = "Preparing…";
    try {
      const response = await fetchWithWake("/api/export-csv", {method: "GET"}, attempt => {
        sessionsStatus.textContent = `The server may be waking up. Retrying export (${attempt}/6)…`;
      });
      if (!response.ok) throw new Error(await errorMessage(response));
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "fatigue_session_logs.csv";
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      sessionsStatus.textContent = "CSV export downloaded.";
    } catch (error) {
      sessionsStatus.textContent = `${error.message || "Export failed."} Use Export CSV to retry.`;
      sessionsStatus.classList.add("field-error");
    } finally {
      exportButton.removeAttribute("aria-busy");
      exportButton.textContent = "Export CSV";
    }
  });

  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => lastPlots.forEach(id => {
      const node = document.getElementById(id);
      if (node && node.data && window.Plotly) Plotly.Plots.resize(node);
    }), 120);
  });
  loadSessions();
})();
