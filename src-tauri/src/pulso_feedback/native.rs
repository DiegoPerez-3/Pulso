use std::mem::size_of;
use tauri::WebviewWindow;
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM},
    Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST},
    UI::{
        HiDpi::GetDpiForWindow,
        Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
        WindowsAndMessaging::{
            GetForegroundWindow, GetWindowRect, IsWindowVisible, SetWindowPos, SWP_NOACTIVATE,
            SWP_NOOWNERZORDER, SWP_NOZORDER, WM_NCDESTROY, WM_WINDOWPOSCHANGED,
        },
    },
};

pub(super) fn focused(window: &WebviewWindow) -> bool {
    window
        .hwnd()
        .is_ok_and(|hwnd| unsafe { GetForegroundWindow() == hwnd.0.cast() })
}

pub(super) fn attach(dot: &WebviewWindow, notice: &WebviewWindow) -> Result<(), String> {
    let dot_hwnd = dot.hwnd().map_err(|e| e.to_string())?;
    let notice_hwnd = notice.hwnd().map_err(|e| e.to_string())?;
    // The callback runs on the window thread, including during Windows' native drag loop.
    let installed = unsafe {
        SetWindowSubclass(
            dot_hwnd.0.cast(),
            Some(follow_dot),
            1,
            notice_hwnd.0 as usize,
        )
    };
    if installed == 0 {
        Err("No se pudo enlazar la posición del aviso flotante.".into())
    } else {
        Ok(())
    }
}

unsafe extern "system" fn follow_dot(
    dot: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    id: usize,
    notice: usize,
) -> LRESULT {
    if message == WM_NCDESTROY {
        unsafe {
            RemoveWindowSubclass(dot, Some(follow_dot), id);
        }
    }
    let result = unsafe { DefSubclassProc(dot, message, wparam, lparam) };
    let notice = notice as HWND;
    if message == WM_WINDOWPOSCHANGED && unsafe { IsWindowVisible(notice) } != 0 {
        position(notice, dot);
    }
    result
}

pub(super) fn position_notice(window: &WebviewWindow, dot: &WebviewWindow) -> Option<()> {
    position(window.hwnd().ok()?.0.cast(), dot.hwnd().ok()?.0.cast())
}

fn position(notice: HWND, dot: HWND) -> Option<()> {
    let mut dot_rect = RECT::default();
    let mut info = MONITORINFO {
        cbSize: size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    let monitor = unsafe { MonitorFromWindow(dot, MONITOR_DEFAULTTONEAREST) };
    if monitor.is_null()
        || unsafe { GetWindowRect(dot, &mut dot_rect) } == 0
        || unsafe { GetMonitorInfoW(monitor, &mut info) } == 0
    {
        return None;
    }
    let dpi = unsafe { GetDpiForWindow(dot) }.max(96);
    let bounds = super::notice_bounds(
        [dot_rect.left, dot_rect.top, dot_rect.right, dot_rect.bottom],
        [
            info.rcWork.left,
            info.rcWork.top,
            info.rcWork.right,
            info.rcWork.bottom,
        ],
        f64::from(dpi) / 96.0,
    );
    let [x, y, width, height] = bounds;
    let mut current = RECT::default();
    if unsafe { GetWindowRect(notice, &mut current) } != 0
        && [current.left, current.top, current.right, current.bottom]
            == [x, y, x + width, y + height]
    {
        return Some(());
    }
    (unsafe {
        SetWindowPos(
            notice,
            std::ptr::null_mut(),
            x,
            y,
            width,
            height,
            SWP_NOACTIVATE | SWP_NOZORDER | SWP_NOOWNERZORDER,
        )
    } != 0)
        .then_some(())
}
