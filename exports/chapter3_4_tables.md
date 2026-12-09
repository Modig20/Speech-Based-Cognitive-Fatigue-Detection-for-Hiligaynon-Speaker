# Thesis Chapter 3 & Chapter 4 Exported Tables
- **Unique Participants (After MD5 Audit):** 21 native Hiligaynon speakers (63 clean sessions)
- **Dropped Duplicate Submissions:** 2 speaker(s)
- **Timeline Windowing:** 8 relative anchors ([0.12, 0.23, 0.34, 0.45, 0.56, 0.67, 0.78, 0.9]) -> 504 clean 15.0s slices, aggregated via progressive late-window weighted probability pooling
- **In-Fold Data Augmentation (Training Folds Only):** Fatigue-safe waveform perturbation (micro time stretch 0.985-1.015x, micro pitch jitter ±0.25 st, temporal shift ±0.35s, Gaussian noise 0.001-0.003) + probabilistic SpecAugment (p=0.5, 1x freq mask <=8 bins, 1x time mask <=45 frames, mean-dB fill) + Spectrogram Mixup (Beta alpha=0.3, p=0.5)
- **Optimization & Target Encoding:** AdamW + CosineDecay LR schedule, Label Smoothing (0.05)
- **Selected Model Configuration:** Trial 1 (AdamW + SpecMixup Baseline) (281,735 parameters, dual-output Keras 3.15.1 & LiteRT `.tflite` export)

## Chapter 3: Hyperparameter & Fine-Tuning Comparison Table (Speaker-Independent 5-Fold CV)
| Trial | Optimizer / LR | Dropout (Conv/Dense) | L2 Reg | Target Encoding | Augmentation | Mean Val Loss | Mean Acc (%) | OOF Precision (%) | OOF Recall (%) | OOF Macro F1 (%) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Trial 1 (AdamW + SpecMixup Baseline) | AdamW (3e-04, Cosine) | 0.2/0.3 | 1e-04 | LabelSmooth(0.05) | Wave+Spec+Mixup | 1.0705 | 44.33 ± 9.17 | 45.4 | 43.84 | 43.49 |
| Trial 2 (Ordinal + Mixup Higher-LR) | AdamW (5e-04, Cosine) | 0.15/0.25 | 5e-05 | OrdinalSoft | Wave+Spec+Mixup | 1.0817 | 36.67 ± 4.57 | 35.93 | 35.72 | 34.19 |
| Trial 3 (Ordinal + Mixup Mid-LR) | AdamW (4e-04, Cosine) | 0.15/0.3 | 5e-05 | OrdinalSoft | Wave+Spec+Mixup | 1.0638 | 42.00 ± 10.89 | 44.62 | 41.52 | 39.96 |

## Chapter 4: Primary 3-Class vs. Secondary 2-Class Binary Ablation Summary
| Task Formulation | Validation | Mean Acc (%) | Peak Fold Acc (%) | OOF Acc (%) | OOF Precision (%) | OOF Recall (%) | OOF Macro F1 (%) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Primary 3-Class (Low [1-2] / Mod [3-4] / High [5-7]) | 5-Fold StratifiedGroupKFold | 44.33 ± 9.17 | 58.33 | 44.44 | 45.4 | 43.84 | 43.49 |
| Secondary 2-Class Binary (Alert [1-3] vs. Fatigued [4-7]) | 5-Fold StratifiedGroupKFold | 54.66 ± 8.20 | 58.33 | 53.97 | 54.32 | 54.13 | 53.55 |

## Chapter 4A: Primary 3-Class 5-Fold StratifiedGroupKFold Summary
| Fold | Val_Speakers | Val_Sessions | Val_Loss | Accuracy (%) | Macro_Precision (%) | Macro_Recall (%) | Macro_F1 (%) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Fold 1 | 5 | 15 | 1.0488 | 46.67 | 44.44 | 44.05 | 43.37 |
| Fold 2 | 4 | 12 | 1.1021 | 41.67 | 56.67 | 48.33 | 40.74 |
| Fold 3 | 4 | 12 | 1.0653 | 33.33 | 13.33 | 26.67 | 17.78 |
| Fold 4 | 4 | 12 | 0.999 | 58.33 | 72.22 | 62.22 | 55.56 |
| Fold 5 | 4 | 12 | 1.1375 | 41.67 | 27.78 | 36.67 | 31.52 |
| Mean ± SD | 21 total | 63 total | 1.0705 | 44.33 ± 9.17 | 42.89 ± 23.21 | 43.59 ± 13.27 | 37.79 ± 14.10 |

### Per-Class Classification Report (N = 63)
| Class | Precision | Recall | F1-Score | Support |
| --- | --- | --- | --- | --- |
| Low | 0.5 | 0.3 | 0.375 | 20 |
| Moderate | 0.4333 | 0.5652 | 0.4906 | 23 |
| High | 0.4286 | 0.45 | 0.439 | 20 |
| Macro Avg | 0.454 | 0.4384 | 0.4349 | 63 |
| Weighted Avg | 0.453 | 0.4444 | 0.4375 | 63 |

### 3x3 Confusion Matrix (Rows = True, Columns = Predicted)
| Ground_Truth | Pred_Low | Pred_Moderate | Pred_High |
| --- | --- | --- | --- |
| True_Low | 6 | 10 | 4 |
| True_Moderate | 2 | 13 | 8 |
| True_High | 4 | 7 | 9 |

## Chapter 4B: Secondary 2-Class Binary Ablation (Alert [1-3] vs. Fatigued [4-7])
| Fold | Val_Speakers | Val_Sessions | Val_Loss | Accuracy (%) | Macro_Precision (%) | Macro_Recall (%) | Macro_F1 (%) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Fold 1 | 4 | 12 | 0.6939 | 58.33 | 75.0 | 64.29 | 55.56 |
| Fold 2 | 4 | 12 | 0.6969 | 58.33 | 61.11 | 58.33 | 55.56 |
| Fold 3 | 5 | 15 | 0.6874 | 40.0 | 38.89 | 39.29 | 38.91 |
| Fold 4 | 4 | 12 | 0.6922 | 58.33 | 77.27 | 58.33 | 49.58 |
| Fold 5 | 4 | 12 | 0.6696 | 58.33 | 58.57 | 58.33 | 58.04 |
| Mean ± SD | 21 total | 63 total | 0.6880 | 54.66 ± 8.20 | 62.17 ± 15.40 | 55.71 ± 9.54 | 51.53 ± 7.71 |

### Binary Per-Class Classification Report (N = 63)
| Class | Precision | Recall | F1-Score | Support |
| --- | --- | --- | --- | --- |
| Alert (1-3) | 0.56 | 0.4375 | 0.4912 | 32 |
| Fatigued (4-7) | 0.5263 | 0.6452 | 0.5797 | 31 |
| Macro Avg | 0.5432 | 0.5413 | 0.5355 | 63 |
| Weighted Avg | 0.5434 | 0.5397 | 0.5348 | 63 |

### 2x2 Binary Confusion Matrix
| Ground_Truth | Pred_Alert (1-3) | Pred_Fatigued (4-7) |
| --- | --- | --- |
| True_Alert (1-3) | 14 | 18 |
| True_Fatigued (4-7) | 11 | 20 |
