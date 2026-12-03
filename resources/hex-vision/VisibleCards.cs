using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

// Physical client coordinates retain the game's real origin on mixed-DPI and secondary monitors.
public static class VisibleCards {
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int L,T,R,B; }
    [StructLayout(LayoutKind.Sequential)] struct Point32 { public int X,Y; }
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindWindow(string cls, string title);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr hwnd, out Rect rect);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr hwnd, ref Point32 point);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);

    public static Rectangle Client(int overlayPid) {
        SetThreadDpiAwarenessContext(new IntPtr(-4));
        IntPtr win = FindWindow("RiotWindowClass", null);
        IntPtr active = GetForegroundWindow();
        uint activePid;
        GetWindowThreadProcessId(active, out activePid);
        if (win == IntPtr.Zero || IsIconic(win) || (active != win && activePid != overlayPid))
            return Rectangle.Empty;

        Rect rect;
        Point32 pt = new Point32();
        if (!GetClientRect(win, out rect) || !ClientToScreen(win,ref pt) || rect.R < 600 || rect.B < 400)
            return Rectangle.Empty;
        return new Rectangle(pt.X,pt.Y,rect.R,rect.B);
    }

    // Capture just the panel's top edge and title strip. Trimmed images use Offset(height).
    public static int Offset(int height) { return (int)(height*.12); }
    public static Bitmap Capture(Rectangle client) {
        int offset = Offset(client.Height);
        Bitmap bitmap = new Bitmap(client.Width, (int)(client.Height*.48)-offset, PixelFormat.Format24bppRgb);
        using (Graphics graphics = Graphics.FromImage(bitmap))
            graphics.CopyFromScreen(client.Left,client.Top+offset,0,0,bitmap.Size);
        return bitmap;
    }

    static int Bright(Color c) { return (int)(.27*c.R+.57*c.G+.16*c.B); }

    // Look for an unbroken bright frame across each card with a dark interior below it.
    static double Edge(Bitmap bm, int center, int top, int height) {
        int lit=0, dark=0;
        for (int i=-4; i<=4; i++) {
            int x=center+(int)(i*height*.022);
            if(x<0 || x>=bm.Width || top<0 || top+(int)(height*.04)>=bm.Height) return 0;
            if (Bright(bm.GetPixel(x,top))>=143) lit++;
            if (Bright(bm.GetPixel(x,top+(int)(height*.04)))<137) dark++;
        }
        return lit<7 || dark<5 ? 0 : (lit+dark)/18.0;
    }

    // Return one center per slot. Broad span and position guarantees exclude the shop and scoreboard.
    public static int[] Find(Bitmap frame, int height, int offset) {
        double best=0;
        int[] result=new int[0];
        for(int count=3;count<=4;count++) {
            foreach(double factor in new double[]{.34,.35,.36,.32,.37,.38}) {
                int[] centers=new int[count];
                for(int i=0;i<count;i++) centers[i]=(int)(frame.Width*.5+(i-(count-1)*.5)*height*factor);
                for(int y=(int)(height*.145);y<(int)(height*.22);y+=Math.Max(1,height/900)) {
                    double score=0; int hits=0;
                    foreach(int x in centers) {
                        double quality=Edge(frame,x,y-offset,height);
                        if(quality>0){hits++; score+=quality;}
                    }
                    if(hits < count-1) continue;
                    // Gaps halfway between adjacent cards must interrupt the luminous top edge.
                    int gaps=0;
                    for(int i=0;i<count-1;i++) {
                        int x=(centers[i]+centers[i+1])/2;
                        if (x>=0 && x<frame.Width && Bright(frame.GetPixel(x,y-offset))<135) gaps++;
                    }
                    if(gaps<count-2) continue;
                    score=score/count+gaps*.05+hits*.015-Math.Abs(factor-.34)*.3;
                    if(score>best){best=score;result=centers;}
                }
            }
        }
        return result;
    }

    public static string TitleKey(Bitmap source, int height, int offset, int[] centers) {
        uint hash=2166136261u;
        int stride=Math.Max(1,height/400);
        foreach (int center in centers) {
            for (int y=(int)(height*.377)-offset; y<(int)Math.Ceiling(height*.425)+1-offset; y+=stride)
                for (int x=Math.Max(0,center-(int)(height*.145)); x<Math.Min(source.Width,center+(int)(height*.145)); x+=stride)
                    hash=unchecked((hash ^ (uint)(Bright(source.GetPixel(x,y))>>3))*16777619u);
        }
        return centers.Length+"-"+hash;
    }

    // Crop title in physical pixels, upscale and pad before feeding WinRT OCR.
    public static Bitmap Titles(Bitmap source, int height, int offset, int[] centers, int width) {
        int cropWidth=(int)(height*.29);
        int cropHeight=(int)(height*.048);
        int top=(int)(height*.377)-offset;
        int scaledHeight=(int)((double)width*cropHeight/cropWidth);
        return TitleSheet(source, centers, top, cropWidth, cropHeight, width, scaledHeight, false);
    }

    // Chinese OCR can skip an isolated two-character line surrounded by a large dark card.
    // A narrower second view enlarges those glyphs while keeping the original wide read.
    public static Bitmap FocusedTitles(Bitmap source, int height, int offset, int[] centers) {
        int cropWidth=(int)Math.Round(height*.14);
        int cropHeight=(int)Math.Round(height*.042);
        int top=(int)Math.Round(height*.383)-offset;
        int width=Math.Min(cropWidth*(height<720 ? 3 : 4), 604);
        int scaledHeight=(int)Math.Round((double)width*cropHeight/cropWidth);
        return TitleSheet(source, centers, top, cropWidth, cropHeight, width, scaledHeight, true);
    }

    // Keep fragments of long titles out of the compact OCR pass. Look just across both
    // cut edges in the text's midline, where a continuing glyph leaves bright strokes.
    static bool HasClippedText(Bitmap source, int left, int top, int width, int height) {
        int guard=Math.Max(2,width/9);
        for(int edge=0;edge<2;edge++) {
            int start=edge==0 ? left-guard : left+width-guard/2;
            int ink=0;
            for(int x=Math.Max(0,start); x<Math.Min(source.Width,start+guard+guard/2); x++)
                for(int y=top+height/4; y<top+height*3/4; y++)
                    if(Bright(source.GetPixel(x,y))>=165 && ++ink>=3) return true;
        }
        return false;
    }

    static Bitmap TitleSheet(Bitmap source, int[] centers, int top, int cropWidth, int cropHeight,
                             int width, int scaledHeight, bool compact) {
        int padX=compact ? 18 : 16, padY=compact ? 18 : 24;
        int step=scaledHeight+padY*2;
        Bitmap sheet=new Bitmap(width+padX*2,step*centers.Length,PixelFormat.Format32bppArgb);
        using(Graphics g=Graphics.FromImage(sheet)) {
            g.Clear(Color.White);
            g.InterpolationMode=InterpolationMode.HighQualityBicubic;
            var attrs=new ImageAttributes();
            using (attrs) {
                var matrix=new ColorMatrix(new []{
                    new float[]{-.27f,-.27f,-.27f,0,0},new float[]{-.57f,-.57f,-.57f,0,0},
                    new float[]{-.16f,-.16f,-.16f,0,0},new float[]{0,0,0,1,0},new float[]{1,1,1,0,1}});
                attrs.SetColorMatrix(matrix);
                for(int i=0;i<centers.Length;i++) {
                    int left=compact ? (int)Math.Round(centers[i]-cropWidth*.5) : centers[i]-cropWidth/2;
                    if(compact && HasClippedText(source,left,top,cropWidth,cropHeight)) continue;
                    g.DrawImage(source,new Rectangle(padX,i*step+padY,width,scaledHeight),left,top,cropWidth,cropHeight,GraphicsUnit.Pixel,attrs);
                }
            }
        }
        return sheet;
    }
}
