"""Read-only native Foundation thermal pressure, no administrative access."""
import ctypes as c
foundation=c.CDLL('/System/Library/Frameworks/Foundation.framework/Foundation')
objc=c.CDLL('/usr/lib/libobjc.A.dylib')
objc.objc_getClass.argtypes=[c.c_char_p];objc.objc_getClass.restype=c.c_void_p
objc.sel_registerName.argtypes=[c.c_char_p];objc.sel_registerName.restype=c.c_void_p
send=c.CFUNCTYPE(c.c_void_p,c.c_void_p,c.c_void_p)(('objc_msgSend',objc))
get=c.CFUNCTYPE(c.c_long,c.c_void_p,c.c_void_p)(('objc_msgSend',objc))
info=send(objc.objc_getClass(b'NSProcessInfo'),objc.sel_registerName(b'processInfo'))
def state():
    if not info:raise RuntimeError('no thermal input')
    return get(info,objc.sel_registerName(b'thermalState'))
