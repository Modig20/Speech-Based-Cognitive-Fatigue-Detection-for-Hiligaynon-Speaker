const audioInput = document.getElementById("audioFile");

audioInput.addEventListener("change", async () => {
  if (!audioInput.files[0]) return;
  const form = new FormData();
  form.append("audio", audioInput.files[0]);
  document.getElementById("predictionEmpty").textContent = "Processing audio...";
  try {
    const response = await fetch("/api/predict", {method: "POST", body: form});
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Prediction failed");
    renderPrediction(data);
  } catch (error) {
    document.getElementById("predictionEmpty").textContent = error.message;
  }
});

function renderPrediction(data) {
  document.getElementById("predictionEmpty").classList.add("hidden");
  const card = document.getElementById("predictionCard");
  card.classList.remove("hidden");
  card.innerHTML = `
    <div class="rounded-xl border border-slate-200 p-4">
      <div class="text-sm text-slate-500">Predicted fatigue level</div>
      <div class="mt-1 text-2xl font-bold text-blue-700">${data.predicted_class}</div>
      <div class="mt-1 text-sm text-slate-600">${data.predicted_class_hiligaynon}</div>
      <div class="mt-3 font-semibold">Confidence: ${(data.confidence * 100).toFixed(1)}%</div>
      ${data.borderline_split ? `<div class="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Borderline split: top-two gap ${(data.borderline_gap * 100).toFixed(1)}%</div>` : ""}
    </div>`;

  const labels = ["Low", "Moderate", "High"];
  const values = [data.probabilities.low, data.probabilities.moderate, data.probabilities.high];
  Plotly.newPlot("probabilityPlot", [{
    type: "bar", orientation: "h", y: labels, x: values,
    text: values.map(v => `${(v * 100).toFixed(1)}%`),
    textposition: "outside", marker: {color: ["#10b981", "#f59e0b", "#ef4444"]}
  }], {margin: {l: 65, r: 30, t: 20, b: 40}, xaxis: {range: [0, 1], tickformat: ".0%"}, height: 240});

  Plotly.newPlot("melPlot", [{
    z: data.mel_spectrogram_db, type: "heatmap", colorscale: "Viridis",
    colorbar: {title: "dB"}
  }], {
    height: 390, margin: {l: 60, r: 20, t: 20, b: 50},
    xaxis: {title: "Time Frames"}, yaxis: {title: "Mel Bins"}
  });

  const stats = data.mel_stats;
  document.getElementById("melStats").innerHTML = `
    <div class="rounded-xl bg-slate-50 p-4">
      <h3 class="font-semibold text-blue-700">File-specific Graph Interpretation</h3>
      <p class="mt-2 text-sm text-slate-700">${data.graph_interpreter.summary_en}</p>
      <p class="mt-2 text-sm text-slate-600">${data.graph_interpreter.summary_hil}</p>
      <div class="mt-3 grid gap-2 text-sm sm:grid-cols-2">
        <span>Peak: ${stats.peak_db.toFixed(2)} dB</span><span>Mean: ${stats.mean_db.toFixed(2)} dB</span>
        <span>Low-frequency mean: ${stats.low_freq_mean_db.toFixed(2)} dB</span><span>High-frequency mean: ${stats.high_freq_mean_db.toFixed(2)} dB</span>
        <span>Silent/low-energy frames: ${stats.silent_frame_pct.toFixed(1)}%</span><span>Threshold: ${stats.silent_threshold_db.toFixed(2)} dB</span>
      </div>
    </div>`;

  const attention = data.temporal_attention;
  if (attention.weights) {
    const weights = attention.weights;
    const times = weights.map((_, i) => (i + 0.5) * 15 / weights.length);
    Plotly.newPlot("attentionPlot", [
      {type: "scatter", mode:"lines", x: times, y: weights, fill:"tozeroy", name:"Attention"},
      {type:"scatter", mode:"markers", x:[attention.peak_timestamp_seconds], y:[attention.peak_weight], name:"Peak", marker:{color:"#dc2626", size:10}}
    ], {height: 240, margin:{l:55,r:20,t:20,b:45}, xaxis:{title:"Seconds"}, yaxis:{title:"Attention weight"}});
  } else {
    document.getElementById("attentionPlot").innerHTML = "<p class='text-sm text-slate-500'>Temporal attention unavailable for this model output.</p>";
  }

  const tips = data.recovery_tips;
  document.getElementById("tipsCard").innerHTML = `
    <div class="rounded-xl border border-blue-100 bg-blue-50 p-4">
      <h3 class="font-semibold text-blue-700">${tips.title_en}</h3>
      <p class="mt-2 text-sm">${tips.body_en}</p>
      <p class="mt-2 text-sm text-slate-600">${tips.title_hil}: ${tips.body_hil}</p>
      <p class="mt-3 text-xs text-slate-500">${data.disclaimer}</p>
    </div>`;
}

async function loadSessions() {
  try {
    const response = await fetch("/api/sessions");
    const rows = await response.json();
    if (!response.ok) throw new Error(rows.detail || "Session data unavailable");
    const head = document.getElementById("sessionsHead");
    const body = document.getElementById("sessionsBody");
    if (!rows.length) {
      head.innerHTML = "";
      body.innerHTML = "<tr><td class='p-4 text-slate-500'>No participant sessions logged yet.</td></tr>";
      return;
    }
    const keys = Object.keys(rows[0]);
    head.innerHTML = `<tr>${keys.map(key => `<th class="p-3">${key}</th>`).join("")}</tr>`;
    body.innerHTML = rows.map(row => `<tr class="border-t">${keys.map(key => `<td class="max-w-xs truncate p-3">${row[key] ?? ""}</td>`).join("")}</tr>`).join("");
  } catch (error) {
    document.getElementById("sessionsBody").innerHTML = `<tr><td class="p-4 text-red-600">${error.message}</td></tr>`;
  }
}

loadSessions();
