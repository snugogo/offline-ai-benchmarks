# 合成离线转写样本

[English](README.md)

本目录提供四段简短英文音频，用于无需录音卡的离线语音转写冒烟测试。所有句子均为新编写的虚构内容。音频在本地合成，不含真人录音、用户内容、账号数据或第三方音频片段。

## 使用方法

在仓库根目录使用 Node.js 18 或更新版本执行：

```sh
node validate-transcription.mjs
node validate-transcription.mjs --json
npm test
```

无需执行 `npm install`，也无需联网或录音设备。将每个 `audio/*.wav` 文件输入离线转写引擎，再把结果与 `manifest.json` 中的 `reference` 或对应的 `references/*.txt` 文件比较。请在本地结果中自行记录应用、模型、引擎、设备、运行参数和输出。本样本包不运行 ASR，不计算 WER，也不会向 Qwen 摘要导出格式增加转写字段。

参考文本包含标点。每个文本文件严格等于清单中的参考文本加一个末尾换行；换行不属于朗读内容。校验器只检查参考文件的一致性，不会规范化 ASR 输出。如果自行比较时需要忽略大小写、标点或空白差异，请明确记录所用规则。

## 样本内容

所有音频均为 RIFF/WAVE、16 kHz、单声道、16 位小端有符号 PCM。时长由 PCM 帧数计算并四舍五入到毫秒。清单记录样本 ID、语言、音色、精确参考文本、时长和 SHA-256 哈希。

| 样本 ID | 语言 | 音色 | 时长 | 参考文本 |
| --- | --- | --- | ---: | --- |
| `en-desk-001` | en-US | slt | 2070 毫秒 | The blue notebook is on the wooden desk. |
| `en-meeting-002` | en-US | rms | 3950 毫秒 | The planning meeting begins at nine thirty on Tuesday morning. |
| `en-order-003` | en-US | slt | 4160 毫秒 | The order contains seventeen green pencils and four red folders. |
| `en-weather-004` | en-US | rms | 4805 毫秒 | A light rain is expected after sunset, so please take an umbrella. |

无第三方依赖的校验器检查 RIFF 块完整性、PCM16、单声道、16 kHz 格式字段、非静音数据、帧数对应的时长、SHA-256、安全且不重复的样本路径与 ID、必需的来源信息，以及参考文本的一致性。

## 来源与重新生成

已提交的音频使用 Flite 2.2-3（Ubuntu `libflite1`），通过 FFmpeg 4.4.2-0ubuntu0.22.04.1 的 `lavfi` `flite` 源滤镜及其内置 `slt`、`rms` 音色生成。确切命令模板见 `manifest.json`。仓库不包含合成器二进制或语音模型。

`node transcription-samples/generate.mjs` 仅供维护者重新生成，要求 FFmpeg 编译时启用 libflite。该命令会重写 WAV、参考文件、时长和哈希。使用其他 Flite 版本时必须更新来源信息。不同构建可能产生不同波形，因此应审查哈希变化，不要把重新生成当作普通格式化操作。

## 限制

Flite 的合成声音较机械，本包只含两种美式英语合成音色。样本不覆盖麦克风噪声、远场、口音、多人重叠、双语混说或自然韵律，适合离线流程与回归检查，但不能用于证明整体转写质量或预测真实场景的 WER。本机引擎没有中文音色，因此刻意不提供中文音频，也不会用纯音或噪声代替语音。

## 许可与再分发

新编写的参考文本和生成的 WAV 样本按 **CC0 1.0 Universal** 发布，详见 `LICENSE.txt`，可以复制、修改和再分发。FFmpeg 与 Flite 仍遵循各自许可证，本目录不分发这些软件。再分发音频时建议同时保留清单和来源信息。
