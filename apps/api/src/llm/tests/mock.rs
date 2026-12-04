//! The mock vendor server for chat (AC-010-39): an Axum app on `127.0.0.1:0` serving
//! `POST /api/v1/chat/completions` (scripted SSE in pieces, with optional delays) and `POST /v1/moderations`,
//! recording every request's headers and body. No test of a real backend ever touches the network.

use std::{
    sync::{Arc, Mutex},
    time::Duration,
};

use axum::{
    body::{Body, Bytes},
    extract::State,
    http::{header, HeaderMap, HeaderValue, StatusCode, Uri},
    response::{IntoResponse, Response},
    Router,
};
use serde_json::Value;

#[derive(Clone, Debug)]
pub struct Scripted {
    pub status: u16,
    pub content_type: &'static str,
    pub pieces: Vec<String>,
    pub delay: Duration,
    pub location: Option<String>,
}

impl Scripted {
    pub fn sse(body: &str, piece: usize) -> Self {
        let pieces = body.as_bytes().chunks(piece.max(1)).map(|c| String::from_utf8_lossy(c).into_owned()).collect();
        Self { status: 200, content_type: "text/event-stream", pieces, delay: Duration::ZERO, location: None }
    }

    pub fn json(status: u16, body: &str) -> Self {
        Self { status, content_type: "application/json", pieces: vec![body.into()], delay: Duration::ZERO, location: None }
    }
}

#[derive(Clone, Debug)]
pub struct Seen {
    pub path: String,
    pub headers: HeaderMap,
    pub body: Value,
}

#[derive(Default)]
struct MockState {
    chat: Option<Scripted>,
    moderation: Option<Scripted>,
    seen: Vec<Seen>,
}

#[derive(Clone)]
pub struct Mock {
    state: Arc<Mutex<MockState>>,
    pub base: String,
}

async fn handler(State(state): State<Arc<Mutex<MockState>>>, uri: Uri, headers: HeaderMap, body: Bytes) -> Response {
    let reply = {
        let mut s = state.lock().unwrap();
        s.seen.push(Seen { path: uri.path().to_owned(), headers, body: serde_json::from_slice(&body).unwrap_or(Value::Null) });
        match uri.path() {
            "/api/v1/chat/completions" => s.chat.clone(),
            "/v1/moderations" => s.moderation.clone(),
            _ => None,
        }
    };
    let Some(r) = reply else { return StatusCode::NOT_FOUND.into_response() };
    let delay = r.delay;
    let pieces = futures_util::stream::unfold(r.pieces.into_iter(), move |mut it| async move {
        let p = it.next()?;
        if !delay.is_zero() {
            tokio::time::sleep(delay).await;
        }
        Some((Ok::<_, std::convert::Infallible>(Bytes::from(p)), it))
    });
    let mut res = Response::new(Body::from_stream(pieces));
    *res.status_mut() = StatusCode::from_u16(r.status).unwrap();
    res.headers_mut().insert(header::CONTENT_TYPE, HeaderValue::from_static(r.content_type));
    if let Some(loc) = r.location {
        res.headers_mut().insert(header::LOCATION, HeaderValue::from_str(&loc).unwrap());
    }
    res
}

impl Mock {
    pub async fn start() -> Self {
        let state = Arc::new(Mutex::new(MockState::default()));
        let app = Router::new().fallback(handler).with_state(state.clone());
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        Self { state, base }
    }

    pub fn chat(&self, r: Scripted) {
        self.state.lock().unwrap().chat = Some(r);
    }

    pub fn moderation(&self, r: Scripted) {
        self.state.lock().unwrap().moderation = Some(r);
    }

    pub fn seen(&self) -> Vec<Seen> {
        self.state.lock().unwrap().seen.clone()
    }
}
