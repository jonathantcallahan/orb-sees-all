//! The floating orb: clicking the orb puts the app's window away and leaves the orb alone on the
//! desktop, in a small transparent window of its own (src/orbWindow.tsx), above other windows and on
//! every Space. Clicking it there brings the app's window back. That window is only hidden meanwhile,
//! never moved or resized, so it comes back as it was.
//!
//! The orb's window is made the first time it's needed and kept, hidden, after. It opens right over
//! the app's orb, and until it has drawn both show the orb in the same place; then the app's window
//! goes. If it never draws, it's put away and the app stays as it is.

use serde::Deserialize;
use serde_json::Value;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
#[cfg(windows)]
use tauri::PhysicalPosition;

/// The floating orb's window.
pub const LABEL: &str = "orb";

/// How long the orb has to draw before the app gives up floating it.
const GIVE_UP_AFTER: Duration = Duration::from_secs(4);

/// How much of a window, across and down, must be on a display to find and grab it there.
const MIN_SHOWING: f64 = 40.0;

/// A rectangle in points, in the desktop's space (its origin at the top left of the main display).
#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Rect {
    fn center(&self) -> (f64, f64) {
        (self.x + self.width / 2.0, self.y + self.height / 2.0)
    }

    /// How far a point is from the rectangle: 0 inside it.
    fn distance_to(&self, (x, y): (f64, f64)) -> f64 {
        let dx = (self.x - x).max(x - (self.x + self.width)).max(0.0);
        let dy = (self.y - y).max(y - (self.y + self.height)).max(0.0);
        dx.hypot(dy)
    }

    fn shows_on(&self, display: &Rect) -> bool {
        let across = (self.x + self.width).min(display.x + display.width) - self.x.max(display.x);
        let down = (self.y + self.height).min(display.y + display.height) - self.y.max(display.y);
        across >= MIN_SHOWING && down >= MIN_SHOWING
    }
}

fn nearest(displays: &[Rect], point: (f64, f64)) -> Option<&Rect> {
    displays.iter().min_by(|a, b| a.distance_to(point).total_cmp(&b.distance_to(point)))
}

/// Where the floating orb opens: right over the app's orb (`orb`, in the window's own points from
/// its top left, at `origin`), kept wholly on the display it's on (`displays`: their usable areas),
/// so it can't open out of reach when the app's window hangs off a screen's edge.
pub fn place_orb(origin: (f64, f64), orb: Rect, displays: &[Rect]) -> Rect {
    let frame = Rect { x: origin.0 + orb.x, y: origin.1 + orb.y, ..orb };
    let Some(display) = nearest(displays, frame.center()) else { return frame };
    Rect {
        x: frame.x.min(display.x + display.width - frame.width).max(display.x),
        y: frame.y.min(display.y + display.height - frame.height).max(display.y),
        ..frame
    }
}

/// Where to put the app's window when it comes back, if none of its displays is there any more (one
/// was unplugged while it was hidden): centered on the display nearest `near`, no larger than it.
/// `None` when it's still on a display, so it comes back exactly where it was.
pub fn back_on_screen(frame: Rect, displays: &[Rect], near: (f64, f64)) -> Option<Rect> {
    if displays.iter().any(|d| frame.shows_on(d)) {
        return None;
    }
    let display = nearest(displays, near)?;
    let width = frame.width.min(display.width);
    let height = frame.height.min(display.height);
    Some(Rect { x: display.x + (display.width - width) / 2.0, y: display.y + (display.height - height) / 2.0, width, height })
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
enum Phase {
    #[default]
    Off,
    /// The orb's window is up, and the app's window waits for it to draw.
    Entering,
    On,
}

/// Whether the orb floats, and what it shows (set by the app's window, read by the orb's).
#[derive(Default)]
struct Floating {
    phase: Phase,
    /// Counts each time floating starts, so a late give-up for an earlier one is ignored.
    attempt: u64,
    state: Option<Value>,
}

impl Floating {
    fn begin(&mut self) -> u64 {
        self.phase = Phase::Entering;
        self.attempt += 1;
        self.attempt
    }

    /// The orb has drawn: whether the app's window should go now.
    fn ready(&mut self) -> bool {
        let entering = self.phase == Phase::Entering;
        if entering {
            self.phase = Phase::On;
        }
        entering
    }

    /// The orb still hasn't drawn for floating `attempt`: whether to put its window away.
    fn give_up(&mut self, attempt: u64) -> bool {
        let stuck = self.phase == Phase::Entering && self.attempt == attempt;
        if stuck {
            self.phase = Phase::Off;
        }
        stuck
    }

    fn end(&mut self) {
        self.phase = Phase::Off;
    }
}

#[derive(Default)]
pub struct FloatingOrb(Mutex<Floating>);

impl FloatingOrb {
    fn with<T>(&self, f: impl FnOnce(&mut Floating) -> T) -> T {
        f(&mut self.0.lock().unwrap_or_else(|e| e.into_inner()))
    }
}

fn to_rect(position: tauri::PhysicalPosition<i32>, size: tauri::PhysicalSize<u32>, scale: f64) -> Rect {
    let p = position.to_logical::<f64>(scale);
    let s = size.to_logical::<f64>(scale);
    Rect { x: p.x, y: p.y, width: s.width, height: s.height }
}

/// Each display's usable area (without the menu bar and Dock), in points.
fn displays(app: &AppHandle) -> Vec<Rect> {
    app.available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| to_rect(m.work_area().position, m.work_area().size, m.scale_factor()))
        .collect()
}

fn frame_of(window: &WebviewWindow) -> Option<Rect> {
    let scale = window.scale_factor().ok()?;
    Some(to_rect(window.outer_position().ok()?, window.outer_size().ok()?, scale))
}

/// Floats the orb, drawn at `rect` in the app's window (in its CSS pixels), showing `state`. False
/// when the app's window can't go: full screen, where hiding it would leave its Space empty.
// Async, so the orb's window isn't made on the main thread (which deadlocks on Windows).
#[tauri::command]
pub async fn enter_orb_mode(app: AppHandle, rect: Rect, state: Value) -> Result<bool, String> {
    let Some(main) = app.get_webview_window("main") else { return Ok(false) };
    if main.is_fullscreen().unwrap_or(false) || !main.is_visible().unwrap_or(false) {
        return Ok(false);
    }
    let scale = main.scale_factor().map_err(|e| e.to_string())?;
    let origin = main.inner_position().map_err(|e| e.to_string())?.to_logical::<f64>(scale);
    let frame = place_orb((origin.x, origin.y), rect, &displays(&app));
    let floating = app.state::<FloatingOrb>();
    floating.with(|f| f.state = Some(state.clone()));
    let attempt = floating.with(Floating::begin);
    match app.get_webview_window(LABEL) {
        Some(orb) => {
            // Moved onto the app's display first, so its size is taken at that display's scale (on
            // Windows, a window's points are its own display's); then the size, as resizing keeps
            // the bottom left where it was; then where it goes.
            move_orb(&orb, frame, scale);
            let _ = orb.set_size(LogicalSize::new(frame.width, frame.height));
            move_orb(&orb, frame, scale);
            let _ = app.emit_to(LABEL, "orb-state", &state);
            let _ = orb.show();
            // Shown again, it says when it has drawn (see orbWindow.tsx): a hidden window there
            // isn't always told it was hidden, so being shown again isn't enough.
            let _ = app.emit_to(LABEL, "orb-float", attempt);
        }
        None => {
            WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App("orb.html".into()))
                .title("Mochi")
                .inner_size(frame.width, frame.height)
                .position(frame.x, frame.y)
                .decorations(false)
                .transparent(true)
                .shadow(false)
                .resizable(false)
                .always_on_top(true)
                .visible_on_all_workspaces(true)
                .skip_taskbar(true)
                // Never the key window, so it doesn't take the keyboard from other apps; a click
                // or drag on it still works while another app is active.
                .focusable(false)
                .focused(false)
                .accept_first_mouse(true)
                .build()
                .map_err(|e| e.to_string())?;
        }
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(GIVE_UP_AFTER);
        if handle.state::<FloatingOrb>().with(|f| f.give_up(attempt)) {
            if let Some(orb) = handle.get_webview_window(LABEL) {
                let _ = orb.hide();
            }
        }
    });
    Ok(true)
}

/// Puts the orb's window at `frame`, in the points of the app's window's display (`scale`). Windows
/// takes a position in pixels, as its displays' points don't line up when their scales differ.
fn move_orb(orb: &WebviewWindow, frame: Rect, scale: f64) {
    #[cfg(windows)]
    let _ = orb.set_position(PhysicalPosition::new((frame.x * scale).round() as i32, (frame.y * scale).round() as i32));
    #[cfg(not(windows))]
    {
        let _ = scale;
        let _ = orb.set_position(LogicalPosition::new(frame.x, frame.y));
    }
}

/// The floating orb has drawn: the app's window goes, if the orb is still meant to float.
#[tauri::command]
pub fn orb_ready(app: AppHandle) {
    if app.state::<FloatingOrb>().with(Floating::ready) {
        if let Some(main) = app.get_webview_window("main") {
            let _ = main.hide();
        }
    }
}

/// The floating orb was clicked: the app comes back.
#[tauri::command]
pub fn leave_orb_mode(app: AppHandle) {
    crate::show_main(&app);
}

/// What the floating orb shows, from the app's window whenever it changes.
#[tauri::command]
pub fn set_orb_state(app: AppHandle, state: Value) {
    app.state::<FloatingOrb>().with(|f| f.state = Some(state.clone()));
    if app.get_webview_window(LABEL).is_some() {
        let _ = app.emit_to(LABEL, "orb-state", &state);
    }
}

/// What the floating orb shows, for its window when it opens.
#[tauri::command]
pub fn orb_state(app: AppHandle) -> Option<Value> {
    app.state::<FloatingOrb>().with(|f| f.state.clone())
}

/// Before the app's window shows again: back onto a display if its own went while it was hidden,
/// near the floating orb when there is one.
pub fn bring_on_screen(app: &AppHandle, main: &WebviewWindow) {
    let Some(frame) = frame_of(main) else { return };
    let orb = app.get_webview_window(LABEL).filter(|w| w.is_visible().unwrap_or(false)).and_then(|w| frame_of(&w));
    let near = orb.unwrap_or(frame).center();
    if let Some(back) = back_on_screen(frame, &displays(app), near) {
        if back.width != frame.width || back.height != frame.height {
            let _ = main.set_size(LogicalSize::new(back.width, back.height));
        }
        let _ = main.set_position(LogicalPosition::new(back.x, back.y));
    }
}

/// Once the app's window is back: the floating orb goes.
pub fn put_away(app: &AppHandle) {
    app.state::<FloatingOrb>().with(Floating::end);
    if let Some(orb) = app.get_webview_window(LABEL) {
        let _ = orb.hide();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const fn rect(x: f64, y: f64, width: f64, height: f64) -> Rect {
        Rect { x, y, width, height }
    }

    /// A laptop screen under the menu bar, and a larger display to its right, a little higher.
    const LAPTOP: Rect = rect(0.0, 25.0, 1512.0, 920.0);
    const EXTERNAL: Rect = rect(1512.0, -200.0, 2560.0, 1415.0);

    #[test]
    fn opens_right_over_the_apps_orb() {
        let orb = rect(20.0, 51.0, 285.0, 285.0);

        let frame = place_orb((100.0, 80.0), orb, &[LAPTOP, EXTERNAL]);

        assert_eq!(frame, rect(120.0, 131.0, 285.0, 285.0));
    }

    #[test]
    fn opens_on_the_display_the_apps_orb_is_on() {
        let orb = rect(20.0, 51.0, 285.0, 285.0);

        let frame = place_orb((2000.0, -100.0), orb, &[LAPTOP, EXTERNAL]);

        assert_eq!(frame, rect(2020.0, -49.0, 285.0, 285.0));
    }

    #[test]
    fn stays_wholly_on_screen_when_the_apps_window_hangs_off_an_edge() {
        let orb = rect(20.0, 51.0, 285.0, 285.0);

        let frame = place_orb((-200.0, 0.0), orb, &[LAPTOP, EXTERNAL]);

        assert_eq!(frame, rect(0.0, 51.0, 285.0, 285.0));
    }

    #[test]
    fn opens_where_it_is_without_any_display_to_keep_it_on() {
        let orb = rect(20.0, 51.0, 285.0, 285.0);

        let frame = place_orb((-200.0, 0.0), orb, &[]);

        assert_eq!(frame, rect(-180.0, 51.0, 285.0, 285.0));
    }

    #[test]
    fn the_app_comes_back_where_it_was_while_its_display_is_there() {
        let window = rect(1600.0, 0.0, 1440.0, 920.0);

        let back = back_on_screen(window, &[LAPTOP, EXTERNAL], (500.0, 500.0));

        assert_eq!(back, None);
    }

    #[test]
    fn the_app_comes_back_where_it_was_with_only_its_corner_on_a_display() {
        let window = rect(-1390.0, 0.0, 1440.0, 920.0);

        let back = back_on_screen(window, &[LAPTOP], (500.0, 500.0));

        assert_eq!(back, None);
    }

    #[test]
    fn the_app_comes_back_centered_near_the_orb_once_its_display_is_gone() {
        let window = rect(1600.0, 0.0, 1440.0, 920.0);

        let back = back_on_screen(window, &[LAPTOP], (300.0, 400.0));

        assert_eq!(back, Some(rect(36.0, 25.0, 1440.0, 920.0)));
    }

    #[test]
    fn the_app_comes_back_no_larger_than_the_display_left() {
        let window = rect(1600.0, -200.0, 2400.0, 1300.0);

        let back = back_on_screen(window, &[LAPTOP], (300.0, 400.0));

        assert_eq!(back, Some(LAPTOP));
    }

    #[test]
    fn the_app_goes_once_the_orb_has_drawn() {
        let mut floating = Floating::default();
        floating.begin();

        let ready = floating.ready();

        assert!(ready);
        assert_eq!(floating.phase, Phase::On);
    }

    #[test]
    fn the_app_stays_when_it_came_back_before_the_orb_drew() {
        let mut floating = Floating::default();
        floating.begin();
        floating.end();

        let ready = floating.ready();

        assert!(!ready);
    }

    #[test]
    fn gives_up_on_an_orb_that_never_draws() {
        let mut floating = Floating::default();
        let attempt = floating.begin();

        let gave_up = floating.give_up(attempt);

        assert!(gave_up);
        assert_eq!(floating.phase, Phase::Off);
    }

    #[test]
    fn keeps_an_orb_that_drew() {
        let mut floating = Floating::default();
        let attempt = floating.begin();
        floating.ready();

        let gave_up = floating.give_up(attempt);

        assert!(!gave_up);
        assert_eq!(floating.phase, Phase::On);
    }

    #[test]
    fn a_late_give_up_leaves_a_newer_float_alone() {
        let mut floating = Floating::default();
        let first = floating.begin();
        floating.end();
        floating.begin();

        let gave_up = floating.give_up(first);

        assert!(!gave_up);
        assert_eq!(floating.phase, Phase::Entering);
    }
}
