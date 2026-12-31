// ----------------------------------------------------------------------------
// AngularScaleBar.js
//
// 天体写真に角度スケール（スケールバー / 円）と天の北・東を描き込む PJSR スクリプト。
// 画像の天文学的解（ImageSolver 等でプレートソルブした結果）を使い、
// 画像上の実際の角距離からバーの長さを求めるので、歪み補正（スプライン）付きの
// 解でも、その位置での正しい 1° の長さになる。
//
// 動作環境: PixInsight 1.9.4 以降（V8 ランタイム）
// ----------------------------------------------------------------------------

// V8 ランタイムで実行する。この指定が無いと旧 SpiderMonkey エンジンで動き、
// DataType などの定数オブジェクトやクラス構文が使えない。
#engine v8

#feature-id    AngularScaleBar : Render > AngularScaleBar
#feature-info  Draws an angular scale bar or circle and an optional north/east \
               compass using the astrometric solution of a plate-solved image.

CoreApplication.ensureMinimumVersion( 1, 9, 4 );

#define TITLE         "AngularScaleBar"
#define VERSION       "1.1.0"
#define SETTINGS_KEY  "AngularScaleBar"

// ----------------------------------------------------------------------------
// 定数
// ----------------------------------------------------------------------------

// 選択できる長さ（分角）。ダイアログの選択肢と、自動縮小の候補を兼ねる。
var SCALE_LENGTHS_ARCMIN = [ 600, 300, 120, 60, 30, 20, 15, 10, 5, 2, 1 ];
// 1′ でも収まらない極端な狭視野用の追加候補（秒角相当を分角で表す）。
var FALLBACK_EXTRA_ARCMIN = [ 0.5, 20/60, 10/60, 5/60, 2/60, 1/60 ];

// 自動縮小で選ぶ長さの上限（画像幅、円の場合は短辺に対する割合）。
var AUTO_FIT_MAX_FRACTION = 0.4;

var POSITION_NAMES = [ "Bottom left", "Bottom center", "Bottom right",
                       "Top left", "Top center", "Top right" ];
var STYLE_NAMES = [ "Bar", "Circle (diameter)" ];

// ----------------------------------------------------------------------------
// パラメータ（Settings に保存して次回に引き継ぐ）
// ----------------------------------------------------------------------------

function ScaleBarParameters()
{
   this.lengthArcmin = 60;     // 1°
   this.style = 0;             // 0 = バー, 1 = 円
   this.autoFit = true;        // 収まらないとき自動で短い長さにする
   this.position = 0;          // POSITION_NAMES のインデックス
   this.compassPosition = -1;  // -1 = 非表示、それ以外は POSITION_NAMES のインデックス
   this.marginPercent = 3;     // 余白（画像短辺に対する %）
   this.color = 0xffffffff;    // AARRGGBB
   this.outline = true;        // 視認性のための縁取り
   this.lineWidth = 0;         // 0 = 自動
   this.fontSize = 0;          // 0 = 自動（ピクセル）
   this.showLabel = true;
   this.newImage = true;       // 新しい画像に描く（元画像は変更しない）
   this.applySTF = false;      // 新しい画像に STF（画面上のストレッチ）を焼き込む

   let fields = [
      [ "lengthArcmin",  DataType.Double  ],
      [ "style",         DataType.Int32   ],
      [ "autoFit",       DataType.Boolean ],
      [ "position",      DataType.Int32   ],
      [ "compassPosition", DataType.Int32 ],
      [ "marginPercent", DataType.Int32   ],
      [ "color",         DataType.Uint32  ],
      [ "outline",       DataType.Boolean ],
      [ "lineWidth",     DataType.Int32   ],
      [ "fontSize",      DataType.Int32   ],
      [ "showLabel",     DataType.Boolean ],
      [ "newImage",      DataType.Boolean ],
      [ "applySTF",      DataType.Boolean ]
   ];

   this.load = function()
   {
      for ( let i = 0; i < fields.length; ++i )
      {
         let v = Settings.read( SETTINGS_KEY + "/" + fields[i][0], fields[i][1] );
         if ( Settings.lastReadOK && v !== null && v !== undefined )
            this[fields[i][0]] = v;
      }
   };

   this.save = function()
   {
      for ( let i = 0; i < fields.length; ++i )
         Settings.write( SETTINGS_KEY + "/" + fields[i][0], fields[i][1], this[fields[i][0]] );
   };
}

// ----------------------------------------------------------------------------
// 球面幾何
// ----------------------------------------------------------------------------

var DEG = Math.PI/180;

// 2 点 (RA, Dec)（度）間の角距離（度）。haversine で小角でも精度良く求める。
function angularSeparation( ra1, dec1, ra2, dec2 )
{
   let sd = Math.sin( (dec2 - dec1)*DEG/2 );
   let sa = Math.sin( (ra2 - ra1)*DEG/2 );
   let h = sd*sd + Math.cos( dec1*DEG )*Math.cos( dec2*DEG )*sa*sa;
   return 2*Math.asin( Math.min( 1, Math.sqrt( h ) ) )/DEG;
}

// (ra, dec) から方位角 bearing（度、北から東回り）に dist（度）進んだ点。
function sphericalDestination( ra, dec, dist, bearing )
{
   let d = dist*DEG, b = bearing*DEG, f1 = dec*DEG, l1 = ra*DEG;
   let sf2 = Math.sin( f1 )*Math.cos( d ) + Math.cos( f1 )*Math.sin( d )*Math.cos( b );
   let f2 = Math.asin( Math.max( -1, Math.min( 1, sf2 ) ) );
   let l2 = l1 + Math.atan2( Math.sin( b )*Math.sin( d )*Math.cos( f1 ),
                             Math.cos( d ) - Math.sin( f1 )*sf2 );
   let ra2 = (l2/DEG) % 360;
   if ( ra2 < 0 )
      ra2 += 360;
   return { ra: ra2, dec: f2/DEG };
}

// 画像座標 → 天球座標。変換できない点では例外。
function toCelestial( window, x, y )
{
   let p = window.imageToCelestial( x, y );
   if ( p === null || p === undefined )
      throw new Error( "Cannot convert image coordinates (" + x.toFixed( 1 ) + ", " + y.toFixed( 1 ) +
                       ") to celestial coordinates." );
   return p;
}

// 画像上の 2 点間の角距離（度）。
function imageSeparation( window, x0, y0, x1, y1 )
{
   let p = toCelestial( window, x0, y0 );
   let q = toCelestial( window, x1, y1 );
   return angularSeparation( p.x, p.y, q.x, q.y );
}

// 方位マークの原点を挟む天球上の 2 点を投影し、画像上の接線方向を求める。
// 北と東を別々に求めるので、鏡像や投影による歪みも反映される。
function compassDirections( window, x, y )
{
   let center = toCelestial( window, x, y );
   let step = Math.min( 0.01, 2*window.resolutionAt( x, y ) );
   let error = "Cannot determine celestial north and east here. Choose another compass position.";
   if ( !(step > 0) || Math.abs( center.y ) >= 90 )
      throw new Error( error );

   let project = function( bearing )
   {
      let q = sphericalDestination( center.x, center.y, step, bearing );
      let p = window.celestialToImage( q.ra, q.dec );
      if ( !p || !Number.isFinite( p.x ) || !Number.isFinite( p.y ) )
         throw new Error( error );
      return p;
   };
   let direction = function( bearing, label )
   {
      let a = project( bearing ), b = project( bearing + 180 );
      let dx = a.x - b.x, dy = a.y - b.y;
      let length = Math.hypot( dx, dy );
      if ( !(length > 0) )
         throw new Error( error );
      return { x: dx/length, y: dy/length, label: label };
   };
   return [ direction( 0, "N" ), direction( 90, "E" ) ];
}

// ----------------------------------------------------------------------------
// 表示用の書式
// ----------------------------------------------------------------------------

function trimNumber( v )
{
   let s = v.toFixed( 2 );
   return s.replace( /\.?0+$/, "" );
}

// 分角を "1°", "30′", "10″" のような文字列にする。
function formatAngle( arcmin, asciiOnly )
{
   let deg = asciiOnly ? " deg" : "\u00B0";
   let min = asciiOnly ? "'" : "\u2032";
   let sec = asciiOnly ? "\"" : "\u2033";
   if ( arcmin >= 60 && Math.abs( arcmin/60 - Math.round( arcmin/60 ) ) < 1e-9 )
      return Math.round( arcmin/60 ).toString() + deg;
   if ( arcmin >= 1 )
      return trimNumber( arcmin ) + min;
   return trimNumber( arcmin*60 ) + sec;
}

// 視野などの角度を読みやすく（度・分・秒を自動選択）。
function formatSize( degrees )
{
   if ( degrees >= 1 )
      return degrees.toFixed( 2 ) + "\u00B0";
   if ( degrees*60 >= 1 )
      return (degrees*60).toFixed( 1 ) + "\u2032";
   return (degrees*3600).toFixed( 1 ) + "\u2033";
}

// ----------------------------------------------------------------------------
// 画像の角度情報（ダイアログ表示用）
// ----------------------------------------------------------------------------

function imageScaleInfo( window )
{
   let W = window.mainView.image.width;
   let H = window.mainView.image.height;
   let res = window.resolutionAt( W/2, H/2 );                 // 度/ピクセル
   let fovX = imageSeparation( window, 0, H/2, W, H/2 );
   let fovY = imageSeparation( window, W/2, 0, W/2, H );
   return { arcsecPerPixel: res*3600, pixelsPerDegree: 1/res, fovX: fovX, fovY: fovY };
}

// ----------------------------------------------------------------------------
// 寸法の決定
// ----------------------------------------------------------------------------

function resolveSizes( W, H, P )
{
   let base = Math.min( W, H );
   let lineWidth = (P.lineWidth > 0) ? P.lineWidth : Math.max( 2, Math.round( base/400 ) );
   let fontPx = (P.fontSize > 0) ? P.fontSize : Math.max( 14, Math.round( base/28 ) );
   return {
      lineWidth: lineWidth,
      fontPx: fontPx,
      margin: Math.round( base*P.marginPercent/100 ),
      gap: Math.max( 2, Math.round( fontPx*0.12 ) ),
      tickHalf: Math.max( 3, Math.round( lineWidth*3 ) ),
      outline: P.outline ? Math.max( 1, Math.round( lineWidth*0.75 ) ) : 0
   };
}

// ----------------------------------------------------------------------------
// レイアウト計算（描画はしない）
//
// metrics: { ascent, descent, textWidth( text ) } — 実際の Font から作る。
// 戻り値: 描画に必要な全座標（画像座標）と、使った長さなどの情報。
// ----------------------------------------------------------------------------

// バー: 指定した角度 thetaDeg になる水平線分を二分法で求める。収まらなければ null。
function solveBar( window, thetaDeg, anchor, y, W, margin )
{
   let avail = W - 2*margin;
   if ( avail <= 1 )
      return null;
   let ends = function( L )
   {
      if ( anchor == "left" )
         return [ margin, margin + L ];
      if ( anchor == "right" )
         return [ W - margin - L, W - margin ];
      return [ W/2 - L/2, W/2 + L/2 ];
   };
   let sepAt = function( L )
   {
      let e = ends( L );
      return imageSeparation( window, e[0], y, e[1], y );
   };
   if ( sepAt( avail ) < thetaDeg )
      return null;
   let lo = 0, hi = avail;
   for ( let i = 0; i < 100 && hi - lo > 1.0e-6; ++i )
   {
      let mid = (lo + hi)/2;
      if ( sepAt( mid ) < thetaDeg )
         lo = mid;
      else
         hi = mid;
   }
   let L = (lo + hi)/2;
   let e = ends( L );
   return { x0: e[0], x1: e[1], y: y, lengthPx: L, measuredDeg: sepAt( L ) };
}

// 天球上の小円（半径 radiusDeg）を画像座標の多角形に投影する。
function projectCircle( window, center, radiusDeg, n )
{
   let pts = new Float64Array( 2*n );
   let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
   for ( let i = 0; i < n; ++i )
   {
      let q = sphericalDestination( center.x, center.y, radiusDeg, 360*i/n );
      let p = window.celestialToImage( q.ra, q.dec );
      if ( p === null || p === undefined )
         return null;
      pts[2*i] = p.x;
      pts[2*i+1] = p.y;
      x0 = Math.min( x0, p.x ); x1 = Math.max( x1, p.x );
      y0 = Math.min( y0, p.y ); y1 = Math.max( y1, p.y );
   }
   return { points: pts, x0: x0, y0: y0, x1: x1, y1: y1 };
}

// 円: 外接矩形が指定の隅に収まるよう中心を反復で合わせる。収まらなければ null。
function solveCircle( window, thetaDeg, anchor, bottom, W, H, margin, topReserve, pad )
{
   let radius = thetaDeg/2;
   let res = window.resolutionAt( W/2, H/2 );
   let r = radius/res;
   if ( 2*r > Math.min( W, H ) )
      return null;

   let left = margin + pad, right = W - margin - pad;
   let top = margin + topReserve + pad, low = H - margin - pad;

   let cx = (anchor == "left") ? left + r : ((anchor == "right") ? right - r : W/2);
   let cy = bottom ? low - r : top + r;
   let c = null;
   for ( let iter = 0; iter < 8; ++iter )
   {
      if ( cx < 0 || cx > W || cy < 0 || cy > H )
         return null;
      let center = toCelestial( window, cx, cy );
      c = projectCircle( window, center, radius, 180 );
      if ( c === null )
         return null;
      let dx = (anchor == "left") ? left - c.x0 :
               ((anchor == "right") ? right - c.x1 : W/2 - (c.x0 + c.x1)/2);
      let dy = bottom ? low - c.y1 : top - c.y0;
      if ( Math.abs( dx ) < 0.05 && Math.abs( dy ) < 0.05 )
         break;
      cx += dx;
      cy += dy;
   }
   let tol = 0.5;
   if ( c.x0 < left - tol || c.x1 > right + tol || c.y0 < top - tol || c.y1 > low + tol )
      return null;
   c.cx = cx;
   c.cy = cy;
   c.diameterPx = Math.max( c.x1 - c.x0, c.y1 - c.y0 );
   return c;
}

function computeLayout( window, P, sizes, metrics )
{
   let W = window.mainView.image.width;
   let H = window.mainView.image.height;
   let anchor = [ "left", "center", "right" ][P.position % 3];
   let bottom = P.position < 3;
   let isCircle = P.style == 1;

   let labelH = P.showLabel ? metrics.ascent + metrics.descent : 0;
   let labelGap = P.showLabel ? sizes.gap : 0;

   // バーの縦位置: [ラベル][すき間][バー] を一塊として上下の隅に置く。
   // （ラベルとバーの間には縁取りの幅も確保する）
   let barBlockH = labelH + labelGap + sizes.outline + 2*sizes.tickHalf;
   let barTop = bottom ? H - sizes.margin - barBlockH : sizes.margin;
   let barY = barTop + labelH + labelGap + sizes.outline + sizes.tickHalf;

   let trySolve = function( arcmin )
   {
      let theta = arcmin/60;
      if ( isCircle )
         return solveCircle( window, theta, anchor, bottom, W, H, sizes.margin,
                             labelH + labelGap, sizes.lineWidth/2 + sizes.outline );
      return solveBar( window, theta, anchor, barY, W, sizes.margin );
   };
   let sizeOf = function( s )
   {
      return isCircle ? s.diameterPx : s.lengthPx;
   };

   let arcmin = P.lengthArcmin;
   let solved = trySolve( arcmin );
   let fallback = false;
   if ( solved === null )
   {
      if ( !P.autoFit )
         throw new Error( "A " + formatAngle( arcmin ) + " scale does not fit in this image. " +
                          "Choose a shorter length or enable automatic fitting." );
      let limit = AUTO_FIT_MAX_FRACTION*(isCircle ? Math.min( W, H ) : W);
      let candidates = SCALE_LENGTHS_ARCMIN.concat( FALLBACK_EXTRA_ARCMIN );
      for ( let i = 0; i < candidates.length; ++i )
      {
         if ( candidates[i] >= arcmin )
            continue;
         let s = trySolve( candidates[i] );
         if ( s !== null && sizeOf( s ) <= limit )
         {
            solved = s;
            arcmin = candidates[i];
            fallback = true;
            break;
         }
      }
      if ( solved === null )
         throw new Error( "Unable to fit an angular scale in this image." );
   }

   let label = formatAngle( arcmin, metrics.asciiOnly );
   let layout = {
      W: W, H: H,
      style: isCircle ? "circle" : "bar",
      arcmin: arcmin,
      requestedArcmin: P.lengthArcmin,
      fallback: fallback,
      label: label,
      sizes: sizes,
      bar: isCircle ? null : solved,
      circle: isCircle ? solved : null,
      text: null
   };

   // 外接矩形（縁取り・線幅・端の目盛りを含める）
   let pad = sizes.lineWidth + sizes.outline + 2;
   let bx0, by0, bx1, by1, centerX, shapeTop;
   if ( isCircle )
   {
      bx0 = solved.x0 - pad; bx1 = solved.x1 + pad;
      by0 = solved.y0 - pad; by1 = solved.y1 + pad;
      centerX = (solved.x0 + solved.x1)/2;
      shapeTop = solved.y0 - sizes.lineWidth/2 - sizes.outline;
   }
   else
   {
      bx0 = solved.x0 - pad; bx1 = solved.x1 + pad;
      by0 = solved.y - sizes.tickHalf - pad; by1 = solved.y + sizes.tickHalf + pad;
      centerX = (solved.x0 + solved.x1)/2;
      shapeTop = solved.y - sizes.tickHalf - sizes.outline;
   }

   if ( P.showLabel )
   {
      let tw = metrics.textWidth( label );
      let tx = centerX - tw/2;
      // 画像の外にはみ出さないよう左右を制限
      tx = Math.max( sizes.margin, Math.min( W - sizes.margin - tw, tx ) );
      let baseline = shapeTop - sizes.gap - metrics.descent;
      layout.text = { x: tx, baseline: baseline, width: tw };
      let tp = sizes.outline + 2;
      bx0 = Math.min( bx0, tx - tp );
      bx1 = Math.max( bx1, tx + tw + tp );
      by0 = Math.min( by0, baseline - metrics.ascent - tp );
      by1 = Math.max( by1, baseline + metrics.descent + tp );
   }

   bx0 = Math.max( 0, Math.floor( bx0 ) );
   by0 = Math.max( 0, Math.floor( by0 ) );
   bx1 = Math.min( W, Math.ceil( bx1 ) );
   by1 = Math.min( H, Math.ceil( by1 ) );
   layout.bounds = { x0: bx0, y0: by0, x1: bx1, y1: by1 };
   return layout;
}

// 方位マークはスケールと独立に配置する。向きによって外接矩形が変わるので、
// 円と同様に原点を反復で合わせ、最終位置での方角を使う。
function computeCompassLayout( window, position, scale )
{
   let W = scale.W, H = scale.H, s = scale.sizes;
   let column = position % 3, bottom = position < 3;
   let length = Math.max( Math.min( W, H )/16, 1.75*s.fontPx, 8*s.lineWidth );
   let head = length/4;
   let labelRadius = length + s.lineWidth/2 + 2*s.outline + s.gap + s.fontPx/2;
   // 原点と文字中心を囲む矩形に、矢じり・文字・縁取りの分を足す。
   let pad = Math.ceil( Math.max( head/2 + s.lineWidth/2, s.fontPx/2 ) + s.outline + 2 );
   let b = scale.bounds;
   let gap = Math.max( s.fontPx/2, 2*s.lineWidth );
   let place = function( left, top, right, low )
   {
      let x = column == 0 ? s.margin - left :
              (column == 2 ? W - s.margin - right : (W - left - right)/2);
      let y = bottom ? H - s.margin - low : s.margin - top;

      // スケールと重なるときは、スケールの位置・角度を保って方位だけ内側に寄せる。
      if ( x + right > b.x0 - gap && x + left < b.x1 + gap &&
           y + low > b.y0 - gap && y + top < b.y1 + gap )
         y = bottom ? b.y0 - gap - low : b.y1 + gap - top;
      return {
         x: x, y: y,
         bounds: { x0: Math.round( x + left ), y0: Math.round( y + top ),
                   x1: Math.round( x + right ), y1: Math.round( y + low ) }
      };
   };

   // 天の極付近などで反復が収束しない場合は、全方位が収まる正方形を使う。
   let radius = labelRadius + pad;
   let fit = place( -radius, -radius, radius, radius );
   // 小さな画像では正方形が収まらなくても、実際の向きなら収まることがある。
   let pos = place( -pad, -pad, pad, pad );
   for ( let i = 0; i < 8; ++i )
   {
      if ( pos.x <= 0 || pos.x >= W || pos.y <= 0 || pos.y >= H )
         break;
      let [n, e] = compassDirections( window, pos.x, pos.y );
      let next = place( Math.min( 0, n.x, e.x )*labelRadius - pad,
                        Math.min( 0, n.y, e.y )*labelRadius - pad,
                        Math.max( 0, n.x, e.x )*labelRadius + pad,
                        Math.max( 0, n.y, e.y )*labelRadius + pad );
      if ( Math.hypot( next.x - pos.x, next.y - pos.y ) < 0.05 )
      {
         fit = next;
         break;
      }
      pos = next;
   }
   let r = fit.bounds;
   if ( r.x0 < s.margin || r.x1 > W - s.margin || r.y0 < s.margin || r.y1 > H - s.margin )
      throw new Error( "Cannot fit the N/E compass here. Choose another position or reduce the font or line width." );
   return {
      sizes: s, x: fit.x, y: fit.y, bounds: r, length: length, head: head,
      labelRadius: labelRadius, arrows: compassDirections( window, fit.x, fit.y )
   };
}

// ----------------------------------------------------------------------------
// 描画
// ----------------------------------------------------------------------------

function makeFont( pixelSize )
{
   let font = new Font( FontFamily.SansSerif );
   font.pixelSize = pixelSize;
   font.bold = true;
   return font;
}

function fontMetrics( font )
{
   // ′ ″ のグリフが無いフォントでは ASCII 表記にする
   let asciiOnly = !(font.isCharDefined( 0x2032 ) && font.isCharDefined( 0x2033 ) && font.isCharDefined( 0x00B0 ));
   return {
      ascent: font.ascent,
      descent: font.descent,
      asciiOnly: asciiOnly,
      textWidth: function( text ) { return font.width( text ); }
   };
}

// 不透明な色にする（JS のビット演算は符号付きになるので >>> 0 で uint32 に戻す）。
function opaque( color )
{
   return (color | 0xff000000) >>> 0;
}

// 主色の明るさから、縁取りの色（黒または白）を決める。
function contrastColor( color )
{
   let r = (color >> 16) & 0xff, g = (color >> 8) & 0xff, b = color & 0xff;
   let lum = 0.2126*r + 0.7152*g + 0.0722*b;
   // 暗い空の上で使うことが多いので、紺や濃い青のような暗い色以外は黒で縁取る
   return (lum > 50) ? 0xff000000 : 0xffffffff;
}

function drawOverlayText( g, text, x, baseline, color, outline )
{
   if ( outline > 0 )
   {
      // 文字の縁取り: 周囲 16 方向にずらして描く
      g.pen = new Pen( contrastColor( color ) );
      for ( let i = 0; i < 16; ++i )
      {
         let a = 2*Math.PI*i/16;
         g.drawText( x + outline*Math.cos( a ), baseline + outline*Math.sin( a ), text );
      }
   }
   g.pen = new Pen( opaque( color ) );
   g.drawText( x, baseline, text );
}

function drawCompassArrows( g, layout )
{
   for ( let d of layout.arrows )
   {
      let x = layout.x + layout.length*d.x, y = layout.y + layout.length*d.y;
      let bx = x - layout.head*d.x, by = y - layout.head*d.y;
      let dx = layout.head*d.y/2, dy = -layout.head*d.x/2;
      g.drawLine( layout.x, layout.y, x, y );
      g.drawLine( x, y, bx + dx, by + dy );
      g.drawLine( x, y, bx - dx, by - dy );
   }
}

function renderOverlay( layout, P, font )
{
   let b = layout.bounds;
   let bw = b.x1 - b.x0, bh = b.y1 - b.y0;
   let bmp = new Bitmap( bw, bh );
   bmp.fill( 0x00000000 );

   let s = layout.sizes;
   let g = new Graphics( bmp );
   try
   {
      g.antialiasing = true;
      g.textAntialiasing = true;
      g.transparentBackground = true;
      g.translateTransformation( -b.x0, -b.y0 );
      g.font = font;

      let passes = [];
      if ( s.outline > 0 )
         passes.push( { color: contrastColor( P.color ), extra: 2*s.outline } );
      passes.push( { color: opaque( P.color ), extra: 0 } );

      for ( let k = 0; k < passes.length; ++k )
      {
         let pass = passes[k];
         let cap = layout.arrows ? PenCap.Round : (pass.extra > 0 ? PenCap.Square : PenCap.Flat);
         let pen = new Pen( pass.color, s.lineWidth + pass.extra, PenStyle.Solid, cap, PenJoin.Round );
         g.pen = pen;
         if ( layout.bar )
         {
            let r = layout.bar;
            g.drawLine( r.x0, r.y, r.x1, r.y );
            g.drawLine( r.x0, r.y - s.tickHalf, r.x0, r.y + s.tickHalf );
            g.drawLine( r.x1, r.y - s.tickHalf, r.x1, r.y + s.tickHalf );
         }
         else if ( layout.circle )
         {
            g.strokePolygon( layout.circle.points, pen );
         }
         else if ( layout.arrows )
            drawCompassArrows( g, layout );
      }

      if ( layout.text )
         drawOverlayText( g, layout.label, layout.text.x, layout.text.baseline, P.color, s.outline );
      if ( layout.arrows )
         for ( let d of layout.arrows )
         {
            // 文字は矢印の向きによらず正立させる。
            let r = font.tightBoundingRect( d.label );
            let x = layout.x + layout.labelRadius*d.x - (r.x0 + r.x1)/2;
            let baseline = layout.y + layout.labelRadius*d.y - (r.y0 + r.y1)/2;
            drawOverlayText( g, d.label, x, baseline, P.color, s.outline );
         }
   }
   finally
   {
      g.end();
   }
   return bmp;
}

// ----------------------------------------------------------------------------
// 実行
// ----------------------------------------------------------------------------

// スケールと方位マークが離れていても、小さなビットマップを別々に合成する。
// PixInsight 1.9.6 の V8 では Image.blend( Bitmap, Point ) が「numeric value expected」
// で失敗するため、数値だけの多重定義 blend( bmp, x, y, x0, y0, x1, y1 ) を使う。
function blendOverlays( image, overlays )
{
   for ( let o of overlays )
      image.blend( o.bmp, o.x, o.y, 0, 0, o.bmp.width, o.bmp.height );
}

// 例外の内容を文字列にする。PJSR のコアメソッドは Error ではなく文字列を
// throw することがあり、その場合 e.message は undefined になる。
function errorText( e )
{
   if ( e === null || e === undefined )
      return "Unknown error";
   if ( typeof e === "string" )
      return e;
   if ( e.message !== undefined )
      return e.message;
   return String( e );
}

function uniqueImageId( base )
{
   let id = base;
   for ( let n = 1; ; ++n )
   {
      let w = ImageWindow.windowById( id );
      if ( !w || w.isNull )
         return id;
      id = base + n.toString();
   }
}

// 元画像を RGB でコピーした新しいウィンドウを作り、描画結果を合成する。
// メタデータ（FITS キーワードと天文学的解）もコピーするので、出力画像も
// そのまま AnnotateImage 等に使える。
function createOutputWindow( src, applySTF, overlays )
{
   let sv = src.mainView;
   let si = sv.image;
   let tmp = new Image( si );
   if ( applySTF )
      tmp.applyDisplayFunction( sv.stf );

   let w = new ImageWindow( si.width, si.height, 3, src.bitsPerSample, src.isFloatSample,
                            true/*color*/, uniqueImageId( sv.id + "_scale" ) );
   let v = w.mainView;
   v.beginProcess( UndoFlag.NoSwapFile );
   let img = v.image;
   for ( let c = 0; c < 3; ++c )
   {
      img.selectedChannel = c;
      tmp.selectedChannel = Math.min( c, tmp.numberOfNominalChannels - 1 );
      img.apply( tmp );
   }
   img.resetSelections();
   blendOverlays( img, overlays );
   v.endProcess();
   tmp.free();

   // STF を焼き込まない場合は、元のビューの STF を引き継いで同じ見た目で表示する
   // （リニア画像が真っ暗に見えないように）。
   if ( !applySTF )
      v.stf = rgbSTF( sv.stf, si.numberOfNominalChannels );

   w.keywords = src.keywords;
   w.copyAstrometricSolution( src );
   return w;
}

// グレースケール画像の STF（成分 0 のみ有効）を、RGB の 3 チャンネルに複製する。
function rgbSTF( stf, nominalChannels )
{
   if ( nominalChannels != 1 )
      return stf;
   return [ stf[0].slice(), stf[0].slice(), stf[0].slice(), stf[3].slice() ];
}

function applyScaleBar( window, P )
{
   if ( window === null || window.isNull )
      throw new Error( "No target image." );
   if ( !window.hasAstrometricSolution )
      throw new Error( "The image has no astrometric solution. Plate-solve it first " +
                       "(Script > Astrometry > ImageSolver)." );

   let W = window.mainView.image.width;
   let H = window.mainView.image.height;
   let sizes = resolveSizes( W, H, P );
   let font = makeFont( sizes.fontPx );
   let metrics = fontMetrics( font );
   let layout = computeLayout( window, P, sizes, metrics );
   let parts = [ layout ];
   if ( P.compassPosition >= 0 )
      parts.push( computeCompassLayout( window, P.compassPosition, layout ) );
   let overlays = parts.map( part => ( {
      bmp: renderOverlay( part, P, font ), x: part.bounds.x0, y: part.bounds.y0
   } ) );

   let target;
   if ( P.newImage )
   {
      target = createOutputWindow( window, P.applySTF, overlays );
      target.show();
      target.zoomToOptimalFit();
   }
   else
   {
      // 元画像に直接描く（Undo 可能）。グレースケール画像は RGB に変換される。
      target = window;
      let view = target.mainView;
      let wasGray = view.image.colorSpace != ColorSpace.RGB;
      let stf = view.stf;
      view.beginProcess();
      if ( wasGray )
         view.image.colorSpace = ColorSpace.RGB;
      blendOverlays( view.image, overlays );
      view.endProcess();
      // RGB に変換した場合、G・B チャンネルにもグレーの STF を適用して見た目を保つ
      if ( wasGray )
         view.stf = rgbSTF( stf, 1 );
   }

   // ログ
   let res = window.resolutionAt( W/2, H/2 )*3600;
   console.writeln( "<end><cbr><b>" + TITLE + " " + VERSION + "</b>" );
   console.writeln( "Image scale at center : " + res.toFixed( 3 ) + " arcsec/px" );
   if ( layout.fallback )
      console.warningln( "** " + formatAngle( layout.requestedArcmin, true ) + " did not fit; using " +
                         formatAngle( layout.arcmin, true ) + " instead." );
   if ( layout.bar )
      console.writeln( "Scale bar             : " + formatAngle( layout.arcmin, true ) + " = " +
                       layout.bar.lengthPx.toFixed( 1 ) + " px (measured on sky: " +
                       (layout.bar.measuredDeg*60).toFixed( 4 ) + " arcmin)" );
   else
      console.writeln( "Scale circle          : diameter " + formatAngle( layout.arcmin, true ) + " = ~" +
                       layout.circle.diameterPx.toFixed( 1 ) + " px" );
   if ( P.compassPosition >= 0 )
      console.writeln( "Compass (N/E)         : " + POSITION_NAMES[P.compassPosition] );
   console.writeln( "Output                : " + target.mainView.id );
   return layout;
}

// ----------------------------------------------------------------------------
// ダイアログ
// ----------------------------------------------------------------------------

// V8 ランタイムでは、コアオブジェクト（Dialog）の継承にはクラス構文が必須。
// 同じランタイムで再実行されても再宣言エラーにならないよう、クラス式を var に代入する。
var ScaleBarDialog = class extends Dialog
{
   constructor( P )
   {
      super();

      this.P = P;
      let labelWidth = Math.max( this.font.width( "Line width (px):" ), this.font.width( "Compass (N/E):" ) ) +
                       this.logicalPixelsToPhysical( 8 );

      let makeLabel = ( text ) =>
      {
         let l = new Label( this );
         l.text = text;
         l.textAlignment = TextAlignment.Right | TextAlignment.VertCenter;
         l.setFixedWidth( labelWidth );
         return l;
      };
      let row = ( items ) =>
      {
         let s = new HorizontalSizer;
         s.spacing = 6;
         for ( let i = 0; i < items.length; ++i )
            s.add( items[i] );
         s.addStretch();
         return s;
      };
      let group = ( title, items ) =>
      {
         let g = new GroupBox( this );
         g.title = title;
         g.sizer = new VerticalSizer;
         g.sizer.margin = 6;
         g.sizer.spacing = 4;
         for ( let i = 0; i < items.length; ++i )
            g.sizer.add( items[i] );
         return g;
      };

      // --- タイトル
      this.help_Label = new Label( this );
      this.help_Label.useRichText = true;
      this.help_Label.wordWrapping = true;
      this.help_Label.text = "<p><b>" + TITLE + " " + VERSION + "</b> &mdash; draws an angular scale " +
                             "and an optional north/east compass using the astrometric solution of the image.</p>";
      this.help_Label.setMinWidth( this.logicalPixelsToPhysical( 420 ) );

      // --- 対象画像
      this.target_List = new ViewList( this );
      this.target_List.getMainViews();
      let aw = ImageWindow.activeWindow;
      if ( aw && !aw.isNull )
         this.target_List.currentView = aw.mainView;
      this.target_List.onViewSelected = ( view ) => this.updateInfo();

      this.info_Label = new Label( this );
      this.info_Label.useRichText = true;
      this.info_Label.wordWrapping = true;

      // --- スケール
      this.length_Combo = new ComboBox( this );
      let selected = 3;
      for ( let i = 0; i < SCALE_LENGTHS_ARCMIN.length; ++i )
      {
         this.length_Combo.addItem( formatAngle( SCALE_LENGTHS_ARCMIN[i] ) );
         if ( Math.abs( SCALE_LENGTHS_ARCMIN[i] - P.lengthArcmin ) < 1e-6 )
            selected = i;
      }
      this.length_Combo.currentItem = selected;
      P.lengthArcmin = SCALE_LENGTHS_ARCMIN[selected];
      this.length_Combo.onItemSelected = ( i ) =>
      {
         P.lengthArcmin = SCALE_LENGTHS_ARCMIN[i];
         this.updateInfo();
      };

      this.style_Combo = new ComboBox( this );
      for ( let i = 0; i < STYLE_NAMES.length; ++i )
         this.style_Combo.addItem( STYLE_NAMES[i] );
      this.style_Combo.currentItem = P.style;
      this.style_Combo.onItemSelected = ( i ) => { P.style = i; };

      this.autoFit_Check = new CheckBox( this );
      this.autoFit_Check.text = "Use a shorter length if it does not fit";
      this.autoFit_Check.checked = P.autoFit;
      this.autoFit_Check.toolTip = "<p>If the selected length does not fit in the image, use the largest " +
                                   "standard length that takes at most 40% of the image.</p>";
      this.autoFit_Check.onCheck = ( checked ) => { P.autoFit = checked; };

      this.showLabel_Check = new CheckBox( this );
      this.showLabel_Check.text = "Show label";
      this.showLabel_Check.checked = P.showLabel;
      this.showLabel_Check.onCheck = ( checked ) => { P.showLabel = checked; };

      // --- 配置
      this.position_Combo = new ComboBox( this );
      for ( let i = 0; i < POSITION_NAMES.length; ++i )
         this.position_Combo.addItem( POSITION_NAMES[i] );
      this.position_Combo.currentItem = P.position;
      this.position_Combo.onItemSelected = ( i ) => { P.position = i; };

      this.compass_Combo = new ComboBox( this );
      this.compass_Combo.addItem( "Off" );
      for ( let name of POSITION_NAMES )
         this.compass_Combo.addItem( name );
      this.compass_Combo.currentItem = P.compassPosition + 1;
      this.compass_Combo.toolTip = "<p>Draw arrows toward celestial north (N) and east (E) at this position. " +
                                  "If the compass overlaps the scale, it moves inward.</p>";
      this.compass_Combo.onItemSelected = ( i ) => { P.compassPosition = i - 1; };

      this.margin_Spin = new SpinBox( this );
      this.margin_Spin.setRange( 0, 20 );
      this.margin_Spin.value = P.marginPercent;
      this.margin_Spin.suffix = " %";
      this.margin_Spin.toolTip = "<p>Distance from the image edges, as a percentage of the shorter image side.</p>";
      this.margin_Spin.onValueUpdated = ( v ) => { P.marginPercent = v; };

      // --- 見た目
      this.color_Combo = new ColorComboBox( this );
      this.color_Combo.currentColor = P.color;
      this.color_Combo.onColorSelected = ( rgba ) => { P.color = rgba; };

      this.outline_Check = new CheckBox( this );
      this.outline_Check.text = "Outline";
      this.outline_Check.checked = P.outline;
      this.outline_Check.toolTip = "<p>Draw a black (or white, for dark colors) outline for visibility " +
                                   "over bright and dark areas.</p>";
      this.outline_Check.onCheck = ( checked ) => { P.outline = checked; };

      this.lineWidth_Spin = new SpinBox( this );
      this.lineWidth_Spin.setRange( 0, 200 );
      this.lineWidth_Spin.minimumValueText = "Auto";
      this.lineWidth_Spin.value = P.lineWidth;
      this.lineWidth_Spin.onValueUpdated = ( v ) => { P.lineWidth = v; };

      this.fontSize_Spin = new SpinBox( this );
      this.fontSize_Spin.setRange( 0, 1000 );
      this.fontSize_Spin.minimumValueText = "Auto";
      this.fontSize_Spin.value = P.fontSize;
      this.fontSize_Spin.onValueUpdated = ( v ) => { P.fontSize = v; };

      // --- 出力
      this.applySTF_Check = new CheckBox( this );
      this.applySTF_Check.text = "Apply the screen stretch (STF) to the new image";
      this.applySTF_Check.checked = P.applySTF;
      this.applySTF_Check.enabled = P.newImage;
      this.applySTF_Check.toolTip = "<p>For linear images: bake the current screen transfer function " +
                                    "into the new image, so it looks as on the screen.</p>";
      this.applySTF_Check.onCheck = ( checked ) => { P.applySTF = checked; };

      this.newImage_Check = new CheckBox( this );
      this.newImage_Check.text = "Create a new image (keep the original unchanged)";
      this.newImage_Check.checked = P.newImage;
      this.newImage_Check.onCheck = ( checked ) =>
      {
         P.newImage = checked;
         this.applySTF_Check.enabled = checked;
      };

      // --- ボタン
      this.ok_Button = new PushButton( this );
      this.ok_Button.text = "OK";
      this.ok_Button.icon = this.scaledResource( ":/icons/ok.png" );
      this.ok_Button.onClick = () =>
      {
         let view = this.target_List.currentView;
         if ( !view || view.isNull )
         {
            (new MessageBox( "<p>Select a target image.</p>", TITLE, StdIcon.Error, StdButton.Ok )).execute();
            return;
         }
         if ( !view.window.hasAstrometricSolution )
         {
            (new MessageBox( "<p>The selected image has no astrometric solution.</p>" +
                             "<p>Plate-solve it first with <i>Script &gt; Astrometry &gt; ImageSolver</i>.</p>",
                             TITLE, StdIcon.Error, StdButton.Ok )).execute();
            return;
         }
         this.ok();
      };

      this.cancel_Button = new PushButton( this );
      this.cancel_Button.text = "Cancel";
      this.cancel_Button.icon = this.scaledResource( ":/icons/cancel.png" );
      this.cancel_Button.onClick = () => this.cancel();

      this.buttons_Sizer = new HorizontalSizer;
      this.buttons_Sizer.spacing = 6;
      this.buttons_Sizer.addStretch();
      this.buttons_Sizer.add( this.ok_Button );
      this.buttons_Sizer.add( this.cancel_Button );

      this.sizer = new VerticalSizer;
      this.sizer.margin = 8;
      this.sizer.spacing = 8;
      this.sizer.add( this.help_Label );
      this.sizer.add( group( "Target image", [ this.target_List, this.info_Label ] ) );
      this.sizer.add( group( "Scale", [
                         row( [ makeLabel( "Length:" ), this.length_Combo ] ),
                         row( [ makeLabel( "Style:" ), this.style_Combo ] ),
                         row( [ makeLabel( "" ), this.autoFit_Check ] ),
                         row( [ makeLabel( "" ), this.showLabel_Check ] ) ] ) );
      this.sizer.add( group( "Placement", [
                         row( [ makeLabel( "Scale position:" ), this.position_Combo ] ),
                         row( [ makeLabel( "Compass (N/E):" ), this.compass_Combo ] ),
                         row( [ makeLabel( "Margin:" ), this.margin_Spin ] ) ] ) );
      this.sizer.add( group( "Appearance", [
                         row( [ makeLabel( "Color:" ), this.color_Combo, this.outline_Check ] ),
                         row( [ makeLabel( "Line width (px):" ), this.lineWidth_Spin ] ),
                         row( [ makeLabel( "Font size (px):" ), this.fontSize_Spin ] ) ] ) );
      this.sizer.add( group( "Output", [ this.newImage_Check, this.applySTF_Check ] ) );
      this.sizer.add( this.buttons_Sizer );

      this.windowTitle = TITLE;

      this.updateInfo();
      this.adjustToContents();
   }

   // 選択中の画像の画素スケール・視野・選択した長さのピクセル数を表示する。
   updateInfo()
   {
      let view = this.target_List.currentView;
      if ( !view || view.isNull )
      {
         this.info_Label.text = "No image selected.";
         return;
      }
      let w = view.window;
      if ( !w.hasAstrometricSolution )
      {
         this.info_Label.text = "<span style=\"color:#c00000;\">No astrometric solution. " +
                                "Run ImageSolver first.</span>";
         return;
      }
      try
      {
         let info = imageScaleInfo( w );
         let lenPx = info.pixelsPerDegree*this.P.lengthArcmin/60;
         this.info_Label.text = "Image scale: " + info.arcsecPerPixel.toFixed( 2 ) + "\u2033/px" +
                                " &nbsp;|&nbsp; Field: " + formatSize( info.fovX ) + " \u00D7 " + formatSize( info.fovY ) +
                                "<br/>" + formatAngle( this.P.lengthArcmin ) + " \u2248 " + lenPx.toFixed( 0 ) +
                                " px at the image center (image width " + view.image.width + " px)";
      }
      catch ( e )
      {
         this.info_Label.text = "<span style=\"color:#c00000;\">" + errorText( e ) + "</span>";
      }
   }
};

// ----------------------------------------------------------------------------

function main()
{
   let P = new ScaleBarParameters();
   P.load();

   let dialog = new ScaleBarDialog( P );
   if ( !dialog.execute() )
      return;

   P.save();
   let view = dialog.target_List.currentView;
   try
   {
      console.show();
      applyScaleBar( view.window, P );
   }
   catch ( e )
   {
      console.criticalln( "<end><cbr>" + TITLE + ": " + errorText( e ) );
      (new MessageBox( "<p>" + errorText( e ) + "</p>", TITLE, StdIcon.Error, StdButton.Ok )).execute();
   }
}

#ifndef ANGULAR_SCALE_BAR_NO_MAIN
main();
#endif
