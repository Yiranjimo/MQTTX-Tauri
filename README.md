<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="MQTTX Tauri" width="128" />
</p>

<h1 align="center">MQTTX Tauri</h1>

<p align="center">
  <strong>基于 Tauri 2 + React + TypeScript 构建的现代化跨平台 MQTT 5.0 桌面客户端</strong>
</p>

<p align="center">
  <a href="https://github.com/emqx/MQTTX"><img src="https://img.shields.io/badge/inspired_by-MQTTX-34c388?style=flat-square" alt="Inspired by MQTTX" /></a>
  <img src="https://img.shields.io/badge/Tauri-2.0-FFC131?style=flat-square&logo=tauri&logoColor=white" alt="Tauri 2" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Rust-stable-DEA584?style=flat-square&logo=rust&logoColor=white" alt="Rust" />
  <img src="https://img.shields.io/badge/MQTT-3.1.1%20%7C%205.0-667eea?style=flat-square" alt="MQTT" />
  <img src="https://img.shields.io/badge/License-Apache--2.0-blue?style=flat-square" alt="License" />
</p>

<p align="center">
  <a href="#-功能特性">功能特性</a> •
  <a href="#-架构设计">架构设计</a> •
  <a href="#-快速开始">快速开始</a> •
  <a href="#-项目结构">项目结构</a> •
  <a href="#-界面预览">界面预览</a> •
  <a href="#-技术栈">技术栈</a>
</p>

---

## 📖 简介

MQTTX Tauri 是对 [EMQ MQTTX](https://github.com/emqx/MQTTX) 桌面客户端的完整重构，采用 **Tauri 2** 作为桌面框架，以 **Rust** 驱动底层 MQTT 连接引擎，前端使用 **React + TypeScript + Ant Design** 构建现代化 UI。

相比原版 Electron 方案，Tauri 2 带来了更小的安装包体积、更低的内存占用和更原生的性能体验。

## ✨ 功能特性

### 🔌 连接管理

- **多连接同时在线**，连接分组（文件夹）管理
- **双协议版本**：MQTT 3.1.1 / MQTT 5.0
- **四种传输方式**：`mqtt://`（TCP）、`mqtts://`（TLS）、`ws://`、`wss://`
- **完整的 SSL/TLS 支持**：CA 证书、客户端证书/私钥（双向认证）、跳过服务端校验、ALPN
- **遗嘱消息（LWT）**：主题 / Payload / QoS / Retain
- **MQTT 5.0 连接属性**：会话过期、接收最大值、最大报文、主题别名最大值、请求响应/问题信息、用户属性
- **自动重连**（可配置间隔与最大次数）、Keep Alive、Clean Start、连接超时

### 📨 发布 / 订阅

- **聊天式消息流**：发布靠右、接收靠左，自动滚动
- **订阅管理**：QoS、别名、颜色标记、启用/停用开关
- **MQTT 5.0 订阅选项**：No Local / Retain as Published / Retain Handling / 订阅标识符
- **发布**：QoS 0/1/2、Retain、MQTT 5.0 发布属性
- **Payload 六种格式**：Plaintext / JSON / Base64 / Hex / CBOR / MsgPack（编码 + 解码双向）
- **定时/间隔自动发送**
- 消息按主题/内容**搜索**、按收发**过滤**、历史分页加载、清空历史

### 🗄️ 数据与扩展

- **SQLite 持久化**：连接 / 订阅 / 消息 / 脚本 / Schema
- **数据导入导出**：JSON / CSV / XML / Excel (.xlsx)
- **脚本引擎**：MQTTX 风格 JavaScript Payload 转换器，可绑定到发布流程，带测试运行器
- **Schema 编解码**：Protobuf / Avro，带测试运行器
- **MQTTX Copilot**：OpenAI 兼容 API 的 MQTT 智能助手（流式输出，API 地址/Key/模型可配置）

### 🎨 其他

- **亮色 / 暗色 / 跟随系统** 三种主题
- **中 / 英双语**
- 应用内**日志页**
- **流量统计**数据采集
- **多窗口**支持

## 🚀 快速开始

### 前置要求

| 依赖                                                              | 版本            | 说明         |
| --------------------------------------------------------------- | ------------- | ---------- |
| [Node.js](https://nodejs.org/)                                  | ≥ 18          | 前端构建运行时    |
| [Rust](https://www.rust-lang.org/tools/install)                 | stable (MSVC) | Tauri 后端编译 |
| [Tauri 2 Prerequisites](https://tauri.app/start/prerequisites/) | —             | 各平台系统依赖    |

### 安装与开发

```bash
# 克隆仓库
git clone <repository-url>
cd mqttx-tauri

# 安装依赖
npm install

# 启动开发模式（桌面应用）
npm run tauri dev

# 纯浏览器冒烟模式（MQTT/DB 为 mock）
npm run dev
```

### 构建生产版本

```bash
npm run tauri build
```

构建产物位于 `src-tauri/target/release/bundle/`，包含各平台安装包（Windows `.msi` / `.exe`、macOS `.dmg`、Linux `.deb` / `.AppImage`）。

## 📁 项目结构

```
mqttx-tauri/
├── src/                          # 前端源码 (React + TypeScript)
│   ├── components/               # 可复用 UI 组件
│   │   ├── ConnectionForm.tsx    # 连接配置表单
│   │   ├── Sidebar.tsx           # 侧边栏导航
│   │   └── TrafficModal.tsx      # 流量统计弹窗
│   ├── pages/                    # 页面组件
│   │   ├── ConnectionsPage.tsx   # 连接管理 & 消息收发
│   │   ├── ScriptsPage.tsx       # 脚本管理
│   │   ├── LogPage.tsx           # 应用日志
│   │   ├── CopilotPage.tsx       # AI Copilot
│   │   ├── SettingsPage.tsx      # 设置
│   │   └── AboutPage.tsx         # 关于
│   ├── services/                 # 业务服务层
│   │   ├── mqtt.ts               # MQTT 连接与通信
│   │   ├── db.ts                 # SQLite 数据层
│   │   ├── codec.ts              # Payload 编解码
│   │   ├── script.ts             # 脚本引擎
│   │   ├── exchange.ts           # 数据导入导出
│   │   └── settings.ts           # 设置管理
│   ├── stores/
│   │   └── app.ts                # Zustand 全局状态
│   ├── types.ts                  # TypeScript 类型定义
│   ├── i18n.ts                   # 国际化配置
│   ├── App.tsx                   # 应用根组件
│   └── main.tsx                  # 入口文件
├── src-tauri/                    # 后端源码 (Rust + Tauri)
│   ├── src/
│   │   ├── lib.rs                # Tauri 插件注册 & 命令
│   │   ├── main.rs               # 应用入口
│   │   └── mqtt.rs               # MQTT 连接引擎
│   ├── Cargo.toml                # Rust 依赖
│   └── tauri.conf.json           # Tauri 配置
├── docs/                         # 文档 & 截图
├── package.json                  # Node 依赖 & 脚本
├── vite.config.ts                # Vite 构建配置
└── tsconfig.json                 # TypeScript 配置
```

## 🖥️ 界面预览

### 连接管理与消息收发

<p align="center">
  <img src="docs/screenshots/layout-wide.png" alt="Connections & Messaging" width="100%" />
</p>

### 暗色主题

<p align="center">
  <img src="docs/screenshots/verify-darktheme.png" alt="Dark Theme" width="100%" />
</p>

###多窗口 & 订阅管理

<p align="center">
  <img src="docs/screenshots/verify-multiwindow.png" alt="Multi-window" width="100%" />
</p>

## 🛠️ 技术栈

| 层级      | 技术                            | 说明                           |
| ------- | ----------------------------- | ---------------------------- |
| 桌面框架    | **Tauri 2**                   | 轻量级跨平台桌面应用框架                 |
| MQTT 引擎 | **rumqttc**                   | Rust MQTT 客户端，支持 v3.1.1 + v5 |
| 前端框架    | **React 19 + TypeScript**     | 类型安全的 UI 开发                  |
| 构建工具    | **Vite 7**                    | 极速前端开发体验                     |
| UI 组件库  | **Ant Design 6**              | 企业级 React 组件库                |
| 状态管理    | **Zustand**                   | 轻量级状态管理                      |
| 数据库     | **SQLite** (tauri-plugin-sql) | 本地数据持久化                      |
| 代码编辑器   | **CodeMirror 6**              | Payload / 脚本编辑               |
| 国际化     | **i18next**                   | 中/英双语支持                      |
| 图表      | **ECharts**                   | 流量统计可视化                      |
| 异步运行时   | **Tokio**                     | Rust 异步任务调度                  |
| TLS     | **rustls**                    | 纯 Rust TLS 实现                |

## 🤝 贡献

欢迎提交 Issue 和 Pull Request！

1. 

## 📄 许可证

本项目基于 [Apache License 2.0](LICENSE) 开源 —— 与原版 [MQTTX](https://github.com/emqx/MQTTX) 一致。

## 🙏 致谢

- [EMQ MQTTX](https://github.com/emqx/MQTTX) — 原版 MQTT 客户端，提供了完整的功能参考和设计灵感
- [Tauri](https://tauri.app/) — 优秀的跨平台桌面应用框架
- [rumqttc](https://github.com/bytebeamio/rumqtt) — 高性能 Rust MQTT 客户端库
- [EMQX](https://www.emqx.io/) — 提供公共测试 Broker `broker.emqx.io`

---

<p align="center">
  <sub>Built with ❤️ using Tauri + React + Rust</sub>
</p>
