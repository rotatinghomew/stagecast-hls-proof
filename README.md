# 双镜像直播的完整性校验和撤回

节目发布端和两个镜像分别提供签名通告及 HLS 对象。镜像可按自身同步速度提供清单。播放器观察使用标准 HTTP。

## 资料约定

programs 描述节目与轨道。announcements 的 body 是原始 UTF-8 JSON 文本，signature 是该文本的 Ed25519 Base64 签名，publicKey 为演练发布端公钥。正文中的 digest 是 SHA-256 十六进制，sequence 从每个 encodeEpoch 内起算，start 与 duration 描述两条轨共享的节目时间，单位为秒。编码器真实分片时长仍以各轨播放列表为准。withdraw 的 notice 引用 release 的 notice，from 和 until 是半开媒体区间。
resources 将某个镜像当时可见的 HTTP 路径指向 objects 中的原始字节。资源重复出现时使用各自标记的 view 运行；两处镜像的数据生命周期相互独立。playbackObservations 是播放器与镜像提供的带时间观察，at 为同一演练时钟上的相对秒。读取操作有独立的 readId。

资料均为合成，位于 `data/records.json`。原始媒体、报文或分片在需要时由记录引用。各类输入的时间表示到达时刻或各自声明的时刻，按字段含义读取。

## 本地运行

需要 Node.js 22。使用标准库，无需下载 npm 依赖。运行 `npm test` 检查约定中的真实数据和本地观察入口。用 `npm run peer -- ridge start 0` 启动对应的同行，输出包含回环地址。同行提供 resources 中该视图的 HTTP 路径。带 hold 的响应在标准输入读到路径后释放。

同行和观察端只提供既有输入、回执数据与实际收发观察。
