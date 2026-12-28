"""Seleccionar una ruta en el diálogo Win32 de la instancia de Pulso del ensayo."""

import ctypes
from ctypes import wintypes
import time


user32 = ctypes.WinDLL("user32", use_last_error=True)
Callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
user32.GetParent.argtypes = [wintypes.HWND]
user32.GetParent.restype = wintypes.HWND
user32.GetDlgItem.argtypes = [wintypes.HWND, ctypes.c_int]
user32.GetDlgItem.restype = wintypes.HWND
user32.SendMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
user32.SendMessageW.restype = wintypes.LPARAM
user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]


def clase(hwnd):
    result = ctypes.create_unicode_buffer(256)
    user32.GetClassNameW(hwnd, result, len(result))
    return result.value


def ventanas(parent=None):
    result = []
    visit = Callback(lambda hwnd, _: result.append(hwnd) is None)
    if parent:
        user32.EnumChildWindows(parent, visit, 0)
    else:
        user32.EnumWindows(visit, 0)
    return result


def proceso(hwnd):
    pid = wintypes.DWORD()
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    return pid.value


def elegir_ruta(pid, path):
    """Interacciona sólo con el selector del PID entregado. La ruta debe existir."""
    path = path.resolve(strict=True)
    expected = ctypes.create_unicode_buffer(str(path))
    deadline = time.monotonic() + 12
    hwnd = None
    while time.monotonic() < deadline:
        dialogs = [w for w in ventanas() if proceso(w) == pid and clase(w) == "#32770" and user32.IsWindowVisible(w)]
        for modal in dialogs:
            for control in ventanas(modal):
                if clase(control) != "Edit" or not user32.IsWindowVisible(control):
                    continue
                # cmb13 / edt1: campo de nombre de archivo o de carpeta de IFileDialog.
                ancestor = control
                while ancestor and ancestor != modal and user32.GetDlgCtrlID(ancestor) not in (1148, 1152):
                    ancestor = user32.GetParent(ancestor)
                if not ancestor or ancestor == modal:
                    continue
                button = user32.GetDlgItem(modal, 1)
                if not button:
                    continue
                hwnd = modal
                user32.SendMessageW(control, 0x000C, 0, ctypes.addressof(expected))  # WM_SETTEXT
                user32.PostMessageW(button, 0x00F5, 0, 0)  # BM_CLICK
                break
            if hwnd:
                break
        if hwnd:
            break
        time.sleep(0.05)
    if not hwnd:
        raise AssertionError(f"No se encontró el selector nativo de la instancia {pid}")
    while time.monotonic() < deadline:
        if not user32.IsWindow(hwnd) or not user32.IsWindowVisible(hwnd):
            return
        time.sleep(0.05)
    raise AssertionError("El selector nativo no confirmó la ruta")
