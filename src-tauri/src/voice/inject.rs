#[cfg(windows)]
pub fn inject_text(text: &str) -> Result<(), String> {
    use std::mem::size_of;
    use std::thread;
    use std::time::{Duration, Instant};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP,
        VK_CONTROL, VK_LCONTROL, VK_MENU, VK_SPACE, VK_V,
    };

    let clean = text.trim();
    if clean.is_empty() {
        return Ok(());
    }

    let mut clipboard = arboard::Clipboard::new()
        .map_err(|e| format!("No se pudo abrir el portapapeles de Windows: {e}"))?;
    let prev_text = clipboard.get_text().ok();
    let prev_image = if prev_text.is_none() {
        clipboard.get_image().ok()
    } else {
        None
    };

    clipboard
        .set_text(clean.to_string())
        .map_err(|e| format!("No se pudo copiar el dictado al portapapeles: {e}"))?;

    let down = |key| unsafe { GetAsyncKeyState(i32::from(key)) } < 0;
    // Give the user a moment to release the dictation shortcut before pasting.
    thread::sleep(Duration::from_millis(55));
    let deadline = Instant::now() + Duration::from_millis(120);
    while Instant::now() < deadline {
        if !down(VK_SPACE) && !down(VK_MENU) && !down(VK_CONTROL) {
            break;
        }
        thread::sleep(Duration::from_millis(15));
    }

    let make_key = |vk: u16, flags: u32| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: vk,
                wScan: 0,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    };

    let keys = [
        make_key(VK_LCONTROL, 0),
        make_key(VK_V, 0),
        make_key(VK_V, KEYEVENTF_KEYUP),
        make_key(VK_LCONTROL, KEYEVENTF_KEYUP),
    ];
    // Send an injected Ctrl down/up together. If the user is still holding
    // Ctrl, send only V and leave the user's modifier alone.
    let held_ctrl = down(VK_CONTROL);
    let press = if held_ctrl { &keys[1..3] } else { &keys[..] };
    let sent = unsafe {
        SendInput(
            press.len() as u32,
            press.as_ptr(),
            size_of::<INPUT>() as i32,
        )
    };
    let pasted = sent == press.len() as u32;
    if !pasted && sent > 0 {
        let mut release = Vec::with_capacity(2);
        if (held_ctrl && sent == 1) || (!held_ctrl && sent == 2) {
            release.push(make_key(VK_V, KEYEVENTF_KEYUP));
        }
        if !held_ctrl {
            release.push(make_key(VK_LCONTROL, KEYEVENTF_KEYUP));
        }
        unsafe {
            SendInput(
                release.len() as u32,
                release.as_ptr(),
                size_of::<INPUT>() as i32,
            )
        };
    }

    thread::sleep(Duration::from_millis(85));

    if let Some(previous) = prev_text {
        let _ = clipboard.set_text(previous);
    } else if let Some(image) = prev_image {
        let _ = clipboard.set_image(image);
    }

    if pasted {
        Ok(())
    } else {
        Err("Windows no permitió enviar la combinación de pegado (Ctrl+V).".to_string())
    }
}

#[cfg(not(windows))]
pub fn inject_text(_text: &str) -> Result<(), String> {
    Err("El pegado global sólo está implementado en Windows.".to_string())
}
