// MQTT connection manager: one rumqttc event loop per connection, bridged to
// the webview through Tauri commands (inbound) and events (outbound).
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};
use tokio::sync::Mutex;

type Task = tauri::async_runtime::JoinHandle<()>;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SslOptions {
    pub enabled: bool,
    #[serde(default)]
    pub verify_server: bool,
    #[serde(default)]
    pub ca_path: Option<String>,
    #[serde(default)]
    pub cert_path: Option<String>,
    #[serde(default)]
    pub key_path: Option<String>,
    #[serde(default)]
    pub alpn: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WillOptions {
    pub topic: String,
    #[serde(default)]
    pub payload: String,
    #[serde(default)]
    pub qos: u8,
    #[serde(default)]
    pub retain: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Mqtt5Properties {
    #[serde(default)]
    pub session_expiry_interval: Option<u32>,
    #[serde(default)]
    pub receive_maximum: Option<u16>,
    #[serde(default)]
    pub maximum_packet_size: Option<u32>,
    #[serde(default)]
    pub topic_alias_maximum: Option<u16>,
    #[serde(default)]
    pub request_response_information: Option<bool>,
    #[serde(default)]
    pub request_problem_information: Option<bool>,
    #[serde(default)]
    pub user_properties: Option<Vec<(String, String)>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectOptions {
    pub id: String,
    pub protocol: String, // mqtt | mqtts | ws | wss
    pub host: String,
    pub port: u16,
    #[serde(default)]
    pub path: Option<String>, // ws path
    pub client_id: String,
    pub mqtt_version: String, // "3.1.1" | "5.0"
    #[serde(default)]
    pub username: Option<String>,
    #[serde(default)]
    pub password: Option<String>,
    #[serde(default = "default_keepalive")]
    pub keepalive: u16,
    #[serde(default = "default_true")]
    pub clean_start: bool,
    #[serde(default = "default_timeout")]
    pub connect_timeout: u64,
    #[serde(default = "default_true")]
    pub auto_reconnect: bool,
    #[serde(default = "default_reconnect_period")]
    pub reconnect_period: u64,
    #[serde(default = "default_max_reconnect")]
    pub max_reconnect_times: u32,
    #[serde(default)]
    pub ssl: Option<SslOptions>,
    #[serde(default)]
    pub will: Option<WillOptions>,
    #[serde(default)]
    pub properties: Option<Mqtt5Properties>,
}

fn default_keepalive() -> u16 {
    60
}
fn default_true() -> bool {
    true
}
fn default_timeout() -> u64 {
    10
}
fn default_reconnect_period() -> u64 {
    4
}
fn default_max_reconnect() -> u32 {
    10
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublishOptions {
    pub id: String,
    pub topic: String,
    /// base64-encoded payload so binary data survives the IPC boundary
    pub payload: String,
    pub qos: u8,
    #[serde(default)]
    pub retain: bool,
    #[serde(default)]
    pub properties: Option<PublishProperties>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublishProperties {
    #[serde(default)]
    pub payload_format_indicator: Option<bool>,
    #[serde(default)]
    pub message_expiry_interval: Option<u32>,
    #[serde(default)]
    pub topic_alias: Option<u16>,
    #[serde(default)]
    pub response_topic: Option<String>,
    #[serde(default)]
    pub correlation_data: Option<String>, // base64
    #[serde(default)]
    pub content_type: Option<String>,
    #[serde(default)]
    pub user_properties: Option<Vec<(String, String)>>,
    #[serde(default)]
    pub subscription_identifiers: Option<Vec<usize>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscribeOptions {
    pub id: String,
    pub topic: String,
    pub qos: u8,
    #[serde(default)]
    pub no_local: bool,
    #[serde(default)]
    pub retain_as_published: bool,
    #[serde(default)]
    pub retain_handling: u8,
    #[serde(default)]
    pub subscription_identifier: Option<usize>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageEvent {
    pub connection_id: String,
    pub topic: String,
    pub payload: String, // base64
    pub qos: u8,
    pub retain: bool,
    pub dup: bool,
    pub properties: Option<serde_json::Value>,
    pub timestamp: i64,
}

enum ClientHandle {
    V4(rumqttc::AsyncClient),
    V5(rumqttc::v5::AsyncClient),
}

struct Session {
    client: ClientHandle,
    task: Task,
}

#[derive(Default)]
pub struct MqttState {
    sessions: Arc<Mutex<HashMap<String, Session>>>,
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn b64(data: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(data)
}

fn from_b64(data: &str) -> Result<Vec<u8>, String> {
    base64::engine::general_purpose::STANDARD
        .decode(data)
        .map_err(|e| format!("invalid base64 payload: {e}"))
}

fn emit<T: Serialize + Clone>(app: &AppHandle, event: &str, payload: T) {
    let _ = app.emit(event, payload);
}

fn tls_config(ssl: &SslOptions) -> Result<rumqttc::TlsConfiguration, String> {
    use std::io::BufReader;

    let mut root_store = rustls::RootCertStore::empty();
    if let Some(ca) = &ssl.ca_path {
        let file = std::fs::File::open(ca).map_err(|e| format!("open CA file: {e}"))?;
        let mut reader = BufReader::new(file);
        for cert in rustls_pemfile::certs(&mut reader) {
            let cert = cert.map_err(|e| format!("parse CA cert: {e}"))?;
            root_store
                .add(cert)
                .map_err(|e| format!("add CA cert: {e}"))?;
        }
    } else {
        root_store.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    }

    let builder = rustls::ClientConfig::builder().with_root_certificates(root_store);

    let mut config = match (&ssl.cert_path, &ssl.key_path) {
        (Some(cert_path), Some(key_path)) => {
            let cert_file =
                std::fs::File::open(cert_path).map_err(|e| format!("open client cert: {e}"))?;
            let certs: Vec<_> = rustls_pemfile::certs(&mut BufReader::new(cert_file))
                .collect::<Result<_, _>>()
                .map_err(|e| format!("parse client cert: {e}"))?;
            let key_file =
                std::fs::File::open(key_path).map_err(|e| format!("open client key: {e}"))?;
            let key = rustls_pemfile::private_key(&mut BufReader::new(key_file))
                .map_err(|e| format!("parse client key: {e}"))?
                .ok_or("no private key found in key file")?;
            builder
                .with_client_auth_cert(certs, key)
                .map_err(|e| format!("client auth: {e}"))?
        }
        _ => builder.with_no_client_auth(),
    };

    if !ssl.verify_server {
        // "SSL Secure: off" mode — accept any server certificate.
        config
            .dangerous()
            .set_certificate_verifier(Arc::new(danger::NoVerifier));
    }
    if let Some(alpn) = &ssl.alpn {
        config.alpn_protocols = alpn.iter().map(|p| p.as_bytes().to_vec()).collect();
    }
    Ok(rumqttc::TlsConfiguration::Rustls(Arc::new(config)))
}

mod danger {
    use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
    use rustls::pki_types::{CertificateDer, ServerName, UnixTime};

    #[derive(Debug)]
    pub struct NoVerifier;

    impl ServerCertVerifier for NoVerifier {
        fn verify_server_cert(
            &self,
            _end_entity: &CertificateDer<'_>,
            _intermediates: &[CertificateDer<'_>],
            _server_name: &ServerName<'_>,
            _ocsp_response: &[u8],
            _now: UnixTime,
        ) -> Result<ServerCertVerified, rustls::Error> {
            Ok(ServerCertVerified::assertion())
        }
        fn verify_tls12_signature(
            &self,
            _message: &[u8],
            _cert: &CertificateDer<'_>,
            _dss: &rustls::DigitallySignedStruct,
        ) -> Result<HandshakeSignatureValid, rustls::Error> {
            Ok(HandshakeSignatureValid::assertion())
        }
        fn verify_tls13_signature(
            &self,
            _message: &[u8],
            _cert: &CertificateDer<'_>,
            _dss: &rustls::DigitallySignedStruct,
        ) -> Result<HandshakeSignatureValid, rustls::Error> {
            Ok(HandshakeSignatureValid::assertion())
        }
        fn supported_verify_schemes(&self) -> Vec<rustls::SignatureScheme> {
            rustls::crypto::ring::default_provider()
                .signature_verification_algorithms
                .supported_schemes()
        }
    }
}

fn ws_url(opts: &ConnectOptions, secure: bool) -> String {
    let scheme = if secure { "wss" } else { "ws" };
    let path = opts.path.clone().unwrap_or_else(|| "/mqtt".into());
    let path = if path.starts_with('/') { path } else { format!("/{path}") };
    format!("{scheme}://{}:{}{path}", opts.host, opts.port)
}

// ---------- v4 (MQTT 3.1.1) ----------

async fn connect_v4(app: AppHandle, opts: ConnectOptions) -> Result<Session, String> {
    use rumqttc::{AsyncClient, Event, LastWill, MqttOptions, Packet, Transport};

    let mut mqtt_opts = match opts.protocol.as_str() {
        "ws" | "wss" => {
            let secure = opts.protocol == "wss";
            let mut o = MqttOptions::new(&opts.client_id, ws_url(&opts, secure), opts.port);
            if secure {
                let ssl = opts.ssl.clone().unwrap_or(SslOptions {
                    enabled: true,
                    verify_server: true,
                    ca_path: None,
                    cert_path: None,
                    key_path: None,
                    alpn: None,
                });
                o.set_transport(Transport::wss_with_config(tls_config(&ssl)?.into()));
            } else {
                o.set_transport(Transport::Ws);
            }
            o
        }
        "mqtts" => {
            let mut o = MqttOptions::new(&opts.client_id, &opts.host, opts.port);
            let ssl = opts.ssl.clone().unwrap_or(SslOptions {
                enabled: true,
                verify_server: true,
                ca_path: None,
                cert_path: None,
                key_path: None,
                alpn: None,
            });
            o.set_transport(Transport::Tls(tls_config(&ssl)?));
            o
        }
        _ => MqttOptions::new(&opts.client_id, &opts.host, opts.port),
    };

    mqtt_opts.set_keep_alive(Duration::from_secs(opts.keepalive as u64));
    mqtt_opts.set_clean_session(opts.clean_start);
    if let (Some(u), Some(p)) = (&opts.username, &opts.password) {
        mqtt_opts.set_credentials(u, p);
    } else if let Some(u) = &opts.username {
        mqtt_opts.set_credentials(u, "");
    }
    if let Some(will) = &opts.will {
        if !will.topic.is_empty() {
            mqtt_opts.set_last_will(LastWill::new(
                &will.topic,
                will.payload.as_bytes().to_vec(),
                qos_v4(will.qos),
                will.retain,
            ));
        }
    }
    mqtt_opts.set_max_packet_size(268435455, 268435455);

    let (client, mut eventloop) = AsyncClient::new(mqtt_opts, 64);
    eventloop.network_options.set_connection_timeout(opts.connect_timeout);

    let conn_id = opts.id.clone();
    let auto_reconnect = opts.auto_reconnect;
    let reconnect_period = opts.reconnect_period.max(1);
    let max_reconnect_times = opts.max_reconnect_times;
    let task = tauri::async_runtime::spawn(async move {
        let mut connected_once = false;
        let mut retries: u32 = 0;
        loop {
            match eventloop.poll().await {
                Ok(Event::Incoming(Packet::ConnAck(_))) => {
                    connected_once = true;
                    retries = 0;
                    emit(
                        &app,
                        "mqtt:connected",
                        serde_json::json!({ "connectionId": conn_id }),
                    );
                }
                Ok(Event::Incoming(Packet::Publish(p))) => {
                    emit(
                        &app,
                        "mqtt:message",
                        MessageEvent {
                            connection_id: conn_id.clone(),
                            topic: p.topic.clone(),
                            payload: b64(&p.payload),
                            qos: p.qos as u8,
                            retain: p.retain,
                            dup: p.dup,
                            properties: None,
                            timestamp: now_ms(),
                        },
                    );
                }
                Ok(_) => {}
                Err(e) => {
                    retries += 1;
                    let give_up =
                        !connected_once || !auto_reconnect || retries > max_reconnect_times;
                    emit(
                        &app,
                        "mqtt:error",
                        serde_json::json!({
                            "connectionId": conn_id,
                            "error": e.to_string(),
                            "reconnecting": !give_up,
                        }),
                    );
                    if give_up {
                        emit(
                            &app,
                            "mqtt:disconnected",
                            serde_json::json!({ "connectionId": conn_id }),
                        );
                        break;
                    }
                    tokio::time::sleep(Duration::from_secs(reconnect_period)).await;
                }
            }
        }
    });

    Ok(Session {
        client: ClientHandle::V4(client),
        task,
    })
}

fn qos_v4(q: u8) -> rumqttc::QoS {
    match q {
        1 => rumqttc::QoS::AtLeastOnce,
        2 => rumqttc::QoS::ExactlyOnce,
        _ => rumqttc::QoS::AtMostOnce,
    }
}

fn qos_v5(q: u8) -> rumqttc::v5::mqttbytes::QoS {
    match q {
        1 => rumqttc::v5::mqttbytes::QoS::AtLeastOnce,
        2 => rumqttc::v5::mqttbytes::QoS::ExactlyOnce,
        _ => rumqttc::v5::mqttbytes::QoS::AtMostOnce,
    }
}

// ---------- v5 (MQTT 5.0) ----------

async fn connect_v5(app: AppHandle, opts: ConnectOptions) -> Result<Session, String> {
    use rumqttc::v5::mqttbytes::v5::{ConnectProperties, LastWill};
    use rumqttc::v5::{AsyncClient, Event, MqttOptions};
    use rumqttc::Transport;

    let mut mqtt_opts = match opts.protocol.as_str() {
        "ws" | "wss" => {
            let secure = opts.protocol == "wss";
            let mut o = MqttOptions::new(&opts.client_id, ws_url(&opts, secure), opts.port);
            if secure {
                let ssl = opts.ssl.clone().unwrap_or(SslOptions {
                    enabled: true,
                    verify_server: true,
                    ca_path: None,
                    cert_path: None,
                    key_path: None,
                    alpn: None,
                });
                o.set_transport(Transport::wss_with_config(tls_config(&ssl)?.into()));
            } else {
                o.set_transport(Transport::Ws);
            }
            o
        }
        "mqtts" => {
            let mut o = MqttOptions::new(&opts.client_id, &opts.host, opts.port);
            let ssl = opts.ssl.clone().unwrap_or(SslOptions {
                enabled: true,
                verify_server: true,
                ca_path: None,
                cert_path: None,
                key_path: None,
                alpn: None,
            });
            o.set_transport(Transport::Tls(tls_config(&ssl)?));
            o
        }
        _ => MqttOptions::new(&opts.client_id, &opts.host, opts.port),
    };

    mqtt_opts.set_keep_alive(Duration::from_secs(opts.keepalive as u64));
    mqtt_opts.set_clean_start(opts.clean_start);
    if let (Some(u), Some(p)) = (&opts.username, &opts.password) {
        mqtt_opts.set_credentials(u, p);
    } else if let Some(u) = &opts.username {
        mqtt_opts.set_credentials(u, "");
    }
    if let Some(props) = &opts.properties {
        let mut cp = ConnectProperties::new();
        cp.session_expiry_interval = props.session_expiry_interval;
        cp.receive_maximum = props.receive_maximum;
        cp.max_packet_size = props.maximum_packet_size;
        cp.topic_alias_max = props.topic_alias_maximum;
        cp.request_response_info = props.request_response_information.map(|b| b as u8);
        cp.request_problem_info = props.request_problem_information.map(|b| b as u8);
        if let Some(ups) = &props.user_properties {
            cp.user_properties = ups.clone();
        }
        mqtt_opts.set_connect_properties(cp);
    }
    if let Some(will) = &opts.will {
        if !will.topic.is_empty() {
            mqtt_opts.set_last_will(LastWill::new(
                &will.topic,
                will.payload.as_bytes().to_vec(),
                qos_v5(will.qos),
                will.retain,
                None,
            ));
        }
    }

    let (client, mut eventloop) = AsyncClient::new(mqtt_opts, 64);

    let conn_id = opts.id.clone();
    let auto_reconnect = opts.auto_reconnect;
    let reconnect_period = opts.reconnect_period.max(1);
    let max_reconnect_times = opts.max_reconnect_times;
    let task = tauri::async_runtime::spawn(async move {
        use rumqttc::v5::mqttbytes::v5::Packet;
        let mut connected_once = false;
        let mut retries: u32 = 0;
        loop {
            match eventloop.poll().await {
                Ok(Event::Incoming(Packet::ConnAck(_))) => {
                    connected_once = true;
                    retries = 0;
                    emit(
                        &app,
                        "mqtt:connected",
                        serde_json::json!({ "connectionId": conn_id }),
                    );
                }
                Ok(Event::Incoming(Packet::Publish(p))) => {
                    let props = p.properties.as_ref().map(|pr| {
                        serde_json::json!({
                            "payloadFormatIndicator": pr.payload_format_indicator,
                            "messageExpiryInterval": pr.message_expiry_interval,
                            "topicAlias": pr.topic_alias,
                            "responseTopic": pr.response_topic,
                            "correlationData": pr.correlation_data.as_ref().map(|d| b64(d)),
                            "userProperties": pr.user_properties,
                            "subscriptionIdentifiers": pr.subscription_identifiers,
                            "contentType": pr.content_type,
                        })
                    });
                    emit(
                        &app,
                        "mqtt:message",
                        MessageEvent {
                            connection_id: conn_id.clone(),
                            topic: String::from_utf8_lossy(&p.topic).to_string(),
                            payload: b64(&p.payload),
                            qos: p.qos as u8,
                            retain: p.retain,
                            dup: p.dup,
                            properties: props,
                            timestamp: now_ms(),
                        },
                    );
                }
                Ok(_) => {}
                Err(e) => {
                    retries += 1;
                    let give_up =
                        !connected_once || !auto_reconnect || retries > max_reconnect_times;
                    emit(
                        &app,
                        "mqtt:error",
                        serde_json::json!({
                            "connectionId": conn_id,
                            "error": e.to_string(),
                            "reconnecting": !give_up,
                        }),
                    );
                    if give_up {
                        emit(
                            &app,
                            "mqtt:disconnected",
                            serde_json::json!({ "connectionId": conn_id }),
                        );
                        break;
                    }
                    tokio::time::sleep(Duration::from_secs(reconnect_period)).await;
                }
            }
        }
    });

    Ok(Session {
        client: ClientHandle::V5(client),
        task,
    })
}

// ---------- commands ----------

#[tauri::command]
pub async fn mqtt_connect(
    app: AppHandle,
    state: State<'_, MqttState>,
    options: ConnectOptions,
) -> Result<(), String> {
    let mut sessions = state.sessions.lock().await;
    if let Some(old) = sessions.remove(&options.id) {
        disconnect_session(old).await;
    }
    let session = if options.mqtt_version == "5.0" {
        connect_v5(app, options.clone()).await?
    } else {
        connect_v4(app, options.clone()).await?
    };
    sessions.insert(options.id, session);
    Ok(())
}

async fn disconnect_session(session: Session) {
    match &session.client {
        ClientHandle::V4(c) => {
            let _ = c.disconnect().await;
        }
        ClientHandle::V5(c) => {
            let _ = c.disconnect().await;
        }
    }
    // Give the DISCONNECT packet a moment to flush, then stop the loop.
    tokio::time::sleep(Duration::from_millis(150)).await;
    session.task.abort();
}

#[tauri::command]
pub async fn mqtt_disconnect(
    app: AppHandle,
    state: State<'_, MqttState>,
    id: String,
) -> Result<(), String> {
    let mut sessions = state.sessions.lock().await;
    if let Some(session) = sessions.remove(&id) {
        disconnect_session(session).await;
    }
    emit(
        &app,
        "mqtt:disconnected",
        serde_json::json!({ "connectionId": id }),
    );
    Ok(())
}

#[tauri::command]
pub async fn mqtt_publish(
    state: State<'_, MqttState>,
    options: PublishOptions,
) -> Result<(), String> {
    let sessions = state.sessions.lock().await;
    let session = sessions.get(&options.id).ok_or("not connected")?;
    let payload = from_b64(&options.payload)?;
    match &session.client {
        ClientHandle::V4(c) => c
            .publish(&options.topic, qos_v4(options.qos), options.retain, payload)
            .await
            .map_err(|e| e.to_string()),
        ClientHandle::V5(c) => {
            use rumqttc::v5::mqttbytes::v5::PublishProperties as PP;
            let props = options.properties.as_ref().map(|p| {
                let mut pp = PP::default();
                pp.payload_format_indicator = p.payload_format_indicator.map(|b| b as u8);
                pp.message_expiry_interval = p.message_expiry_interval;
                pp.topic_alias = p.topic_alias;
                pp.response_topic = p.response_topic.clone();
                pp.correlation_data = p
                    .correlation_data
                    .as_ref()
                    .and_then(|d| from_b64(d).ok())
                    .map(Into::into);
                pp.content_type = p.content_type.clone();
                if let Some(ups) = &p.user_properties {
                    pp.user_properties = ups.clone();
                }
                pp
            });
            c.publish_with_properties(
                &options.topic,
                qos_v5(options.qos),
                options.retain,
                payload,
                props.unwrap_or_default(),
            )
            .await
            .map_err(|e| e.to_string())
        }
    }
}

#[tauri::command]
pub async fn mqtt_subscribe(
    state: State<'_, MqttState>,
    options: SubscribeOptions,
) -> Result<(), String> {
    let sessions = state.sessions.lock().await;
    let session = sessions.get(&options.id).ok_or("not connected")?;
    match &session.client {
        ClientHandle::V4(c) => c
            .subscribe(&options.topic, qos_v4(options.qos))
            .await
            .map_err(|e| e.to_string()),
        ClientHandle::V5(c) => {
            use rumqttc::v5::mqttbytes::v5::{Filter, RetainForwardRule, SubscribeProperties};
            let mut filter = Filter::new(&options.topic, qos_v5(options.qos));
            filter.nolocal = options.no_local;
            filter.preserve_retain = options.retain_as_published;
            filter.retain_forward_rule = match options.retain_handling {
                1 => RetainForwardRule::OnNewSubscribe,
                2 => RetainForwardRule::Never,
                _ => RetainForwardRule::OnEverySubscribe,
            };
            let props = options.subscription_identifier.map(|id| SubscribeProperties {
                id: Some(id),
                user_properties: vec![],
            });
            c.subscribe_many_with_properties(
                [filter],
                props.unwrap_or(SubscribeProperties {
                    id: None,
                    user_properties: vec![],
                }),
            )
            .await
            .map_err(|e| e.to_string())
        }
    }
}

#[tauri::command]
pub async fn mqtt_unsubscribe(
    state: State<'_, MqttState>,
    id: String,
    topic: String,
) -> Result<(), String> {
    let sessions = state.sessions.lock().await;
    let session = sessions.get(&id).ok_or("not connected")?;
    match &session.client {
        ClientHandle::V4(c) => c.unsubscribe(&topic).await.map_err(|e| e.to_string()),
        ClientHandle::V5(c) => c.unsubscribe(&topic).await.map_err(|e| e.to_string()),
    }
}

#[tauri::command]
pub async fn mqtt_connected_ids(state: State<'_, MqttState>) -> Result<Vec<String>, String> {
    let sessions = state.sessions.lock().await;
    Ok(sessions.keys().cloned().collect())
}
