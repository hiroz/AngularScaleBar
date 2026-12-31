// Run in the PixInsight Process Console: run -x=auto "/path/to/tests/CompassTests.js"
#engine v8
#define ANGULAR_SCALE_BAR_NO_MAIN
#include "../AngularScaleBar.js"

// Synthetic TAN solution in PixInsight image coordinates (y increases downward).
function setTestSolution( w, dec, matrix )
{
   function property( name, value, type )
   {
      w.mainView.setPropertyValue( "PCL:AstrometricSolution:" + name, value, type,
                                   PropertyAttribute.Storable | PropertyAttribute.Permanent );
   }
   property( "ProjectionSystem", "Gnomonic", PropertyType.String );
   property( "ReferenceCelestialCoordinates", new Vector( [0, dec] ), PropertyType.F64Vector );
   let image = w.mainView.image;
   let center = new Vector( [image.width/2, image.height/2] );
   property( "ReferenceImageCoordinates", center, PropertyType.F64Vector );
   property( "ReferenceNativeCoordinates", new Vector( [0, 90] ), PropertyType.F64Vector );
   property( "CelestialPoleNativeCoordinates", new Vector( [180, 90] ), PropertyType.F64Vector );
   property( "LinearTransformationMatrix", new Matrix( matrix, 2, 2 ), PropertyType.F64Matrix );
   w.regenerateAstrometricSolution();
}

// Independently measure the bearing on the sky of a short step along each arrow.
function checkCompass( w, scale, compass, bitmap )
{
   let a = scale.bounds, b = compass.bounds;
   if ( b.x0 < 0 || b.y0 < 0 || b.x1 > scale.W || b.y1 > scale.H )
      throw new Error( "Compass outside image" );
   if ( b.x1 > a.x0 && b.x0 < a.x1 && b.y1 > a.y0 && b.y0 < a.y1 )
      throw new Error( "Compass overlaps scale" );

   let p = w.imageToCelestial( compass.x, compass.y );
   if ( compass.arrows.map( d => d.label ).join( "" ) != "NE" )
      throw new Error( "Missing direction labels" );
   for ( let d of compass.arrows )
   {
      let q = w.imageToCelestial( compass.x + 0.05*d.x, compass.y + 0.05*d.y );
      let da = (q.x - p.x)*DEG;
      let east = Math.sin( da )*Math.cos( q.y*DEG );
      let north = Math.sin( q.y*DEG )*Math.cos( p.y*DEG ) -
                  Math.cos( q.y*DEG )*Math.sin( p.y*DEG )*Math.cos( da );
      let bearing = Math.atan2( east, north )/DEG;
      if ( !Number.isFinite( bearing ) || Math.abs( bearing - (d.label == "N" ? 0 : 90) ) > 0.001 )
         throw new Error( "Unexpected bearing for " + d.label + ": " + bearing );

      let x = Math.floor( compass.x + compass.length*d.x/2 ) - b.x0;
      let y = Math.floor( compass.y + compass.length*d.y/2 ) - b.y0;
      if ( (bitmap.pixel( x, y ) >>> 24) == 0 )
         throw new Error( "Missing arrow shaft for " + d.label );
   }
}

function testCompass()
{
   let P = new ScaleBarParameters();
   if ( P.compassPosition != -1 )
      throw new Error( "Compass should default to Off" );

   let count = 0;
   let regular = [-0.001, 0, 0, -0.001];
   let oblique = [-0.0008, -0.0006, 0.0006, -0.0008];
   for ( let [dec, matrix, arcmin = 10] of [
      [30, regular],                              // north up, east left, RA wraps at 0
      [-30, [0.001, 0, 0, -0.001]],               // mirrored
      [10, [0, 0.001, -0.001, 0]],                // quarter turn
      [56, oblique],
      [71, [-0.08, 0, 0, -0.08], 600],           // wide field, nonorthogonal axes
      [89.72, regular]                            // pole near the top center
   ] )
   {
      let w = new ImageWindow( 1000, 700, 1, 32, true, false );
      try
      {
         setTestSolution( w, dec, matrix );
         P.lengthArcmin = arcmin;
         for ( P.style of [0, 1] )
            for ( P.marginPercent of [0, 3, 20] )
               for ( P.position = 0; P.position < POSITION_NAMES.length; ++P.position )
               {
                  let sizes = resolveSizes( 1000, 700, P );
                  let font = makeFont( sizes.fontPx );
                  let scale = computeLayout( w, P, sizes, fontMetrics( font ) );
                  for ( let i = 0; i < POSITION_NAMES.length; ++i )
                  {
                     let compass = computeCompassLayout( w, i, scale );
                     checkCompass( w, scale, compass, renderOverlay( compass, P, font ) );
                     ++count;
                  }
               }
      }
      finally
      {
         w.forceClose();
      }
   }

   // The actual arrows fit beside the scale even though a full square would not.
   let small = new ImageWindow( 344, 124, 1, 32, true, false );
   try
   {
      setTestSolution( small, 45, oblique );
      P = new ScaleBarParameters();
      P.lengthArcmin = 10;
      P.marginPercent = 12;
      P.fontSize = 24;
      P.position = 2;
      let sizes = resolveSizes( 344, 124, P );
      let font = makeFont( sizes.fontPx );
      let scale = computeLayout( small, P, sizes, fontMetrics( font ) );
      let compass = computeCompassLayout( small, 0, scale );
      checkCompass( small, scale, compass, renderOverlay( compass, P, font ) );
      ++count;
   }
   finally
   {
      small.forceClose();
   }
   console.writeln( count + " compass tests passed." );
}

testCompass();
