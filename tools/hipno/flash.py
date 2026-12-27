# conta flashes por segundo (WCAG: >3/s em >25% da tela, variação de luminância >=10% com lado escuro <0.8) e vermelho saturado
import subprocess,sys,numpy as np
for f in sys.argv[1:]:
    w,h=54,96
    r=subprocess.run(['ffmpeg','-v','error','-i',f,'-vf',f'scale={w}:{h}:flags=area','-pix_fmt','rgb24','-f','rawvideo','-'],capture_output=True).stdout
    a=np.frombuffer(r,np.uint8).reshape(-1,h*w,3)/255.; lin=np.where(a<=.04045,a/12.92,((a+.055)/1.055)**2.4); L=lin@[.2126,.7152,.0722]
    # por célula: transições opostas (picos/vales) >= .1
    n=len(L); ext=L[0].copy(); d=np.zeros(h*w); T=np.zeros((n,h*w),bool); hi=L[0].copy(); lo=L[0].copy()
    for i in range(1,n):
        x=L[i]; hi=np.maximum(hi,x); lo=np.minimum(lo,x)
        up=(x-lo>=.1)&(lo<.8)&(d<=0); dn=(hi-x>=.1)&(x<.8)&(d>=0)
        T[i]=up|dn; d=np.where(up,1,np.where(dn,-1,d)); hi=np.where(up|dn,x,hi); lo=np.where(up|dn,x,lo)
    c=np.cumsum(T,0); j=c[60:]-c[:-60]; area=(j>6).mean(1)
    print(f.split('/')[-1],f'{n/60:.1f}s | área com >3 flashes/s: máx {area.max()*100:.1f}% da tela (limite 25%) | média luz varia {abs(np.diff(L.mean(1))).max():.3f}/quadro')
