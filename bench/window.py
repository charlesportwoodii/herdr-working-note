# Posts mouse and key messages to the test window only (found by process id).
import ctypes as c, sys, time
from ctypes import wintypes as w
u=c.WinDLL('user32',use_last_error=True); k=c.WinDLL('kernel32')
u.PostMessageW.argtypes=[w.HWND,w.UINT,c.c_size_t,c.c_ssize_t]
u.SetProcessDpiAwarenessContext(c.c_void_p(-4))
def hwnd(pid):
    found=[]
    @c.WINFUNCTYPE(w.BOOL,w.HWND,w.LPARAM)
    def cb(h,_):
        p=w.DWORD(); u.GetWindowThreadProcessId(h,c.byref(p))
        if p.value==pid and u.IsWindowVisible(h): found.append(h)
        return True
    u.EnumWindows(cb,0); return found[0]
VK={'enter':13,'tab':9,'backspace':8,'escape':27,'up':38,'down':40,'left':37,'right':39,'home':36,'end':35,'delete':46,'space':32}
MOD={'ctrl':0x11,'shift':0x10,'alt':0x12}
class Win:
    def __init__(s,pid):
        s.h=hwnd(pid); p=w.DWORD(); s.t=u.GetWindowThreadProcessId(s.h,c.byref(p))
    def aside(s):
        # Shows the window outside the screens, below all others, without the focus: checks must not disturb anyone.
        # Two times: Windows can change the size when the window comes to a screen with another scale.
        u.ShowWindow(s.h,4)
        for _ in range(2): u.SetWindowPos(s.h,w.HWND(1),-4000,100,1920,1230,0x0010); time.sleep(.4)
    def post(s,m,a,b): u.PostMessageW(s.h,m,a,b)
    def click(s,x,y,n=1):
        lp=(int(y)<<16)|int(x); s.post(0x200,0,lp); time.sleep(.04)
        for i in range(n):
            s.post(0x201 if i==0 else 0x203,1,lp); time.sleep(.03); s.post(0x202,0,lp); time.sleep(.03)
    def right_click(s,x,y):
        lp=(int(y)<<16)|int(x); s.post(0x200,0,lp); time.sleep(.04); s.post(0x204,2,lp); time.sleep(.03); s.post(0x205,0,lp)
    def move(s,x,y): s.post(0x200,0,(int(y)<<16)|int(x))
    def drag(s,x,y,x2,y2):
        L=lambda a,b:(int(b)<<16)|int(a)
        s.post(0x200,0,L(x,y)); s.post(0x201,1,L(x,y)); time.sleep(.05)
        for i in range(1,9): s.post(0x200,1,L(x+(x2-x)*i/8,y+(y2-y)*i/8)); time.sleep(.03)
        s.post(0x202,0,L(x2,y2))
    def text(s,t,delay=.015):
        for ch in t:
            vk=u.VkKeyScanW(ord(ch))
            if ch=='\n': s.key('enter')
            else:
                shift=(vk>>8)&1
                s.key(ch,shift=bool(shift),vk=vk&255)
            time.sleep(delay)
    def key(s,name,shift=False,vk=None):
        parts=name.split('-') if len(name)>1 else [name]
        mods=[MOD[p] for p in parts[:-1]]+([0x10] if shift else [])
        if vk is None:
            n=parts[-1]; vk=VK.get(n) or (u.VkKeyScanW(ord(n))&255)
        # The window must see exactly these modifiers, whatever is held on the real keyboard.
        me=k.GetCurrentThreadId(); st=(c.c_ubyte*256)(); u.AttachThreadInput(me,s.t,True)
        for m,left in ((0x11,0xA2),(0x10,0xA0),(0x12,0xA4)): st[m]=st[left]=0x80 if m in mods else 0
        u.SetKeyboardState(st)
        sc=u.MapVirtualKeyW(vk,0); lp=1|(sc<<16)|((1<<24) if vk in (33,34,35,36,37,38,39,40,45,46) else 0)
        s.post(0x100,vk,lp); u.SendMessageW(s.h,0,0,0); time.sleep(.06 if mods else .02); s.post(0x101,vk,lp|(3<<30)); u.SendMessageW(s.h,0,0,0)
        # A busy window reads the key later: the modifier must still be down then, and up for the next key.
        if mods: time.sleep(.05); u.SetKeyboardState((c.c_ubyte*256)())
        u.AttachThreadInput(me,s.t,False)
if __name__=='__main__':
    win=Win(int(sys.argv[1])); a=sys.argv[2:]
    if a[0]=='aside': win.aside()
    elif a[0]=='click': win.click(float(a[1]),float(a[2]),int(a[3]) if len(a)>3 else 1)
    elif a[0]=='text': win.text(a[1])
    elif a[0]=='keys':
        for x in a[1:]: win.key(x); time.sleep(.05)
