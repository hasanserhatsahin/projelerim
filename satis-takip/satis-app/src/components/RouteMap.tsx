import { useEffect, useMemo, useRef } from 'react';
import { Linking, View, ViewStyle } from 'react-native';
import Constants from 'expo-constants';
import MapView, { Marker, PROVIDER_GOOGLE } from 'react-native-maps';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { C } from './ui';
import { directionsUrl } from '../lib/repo';
import { showError } from '../lib/hooks';

export interface MapPoint { id: number; title: string; subtitle?: string; lat: number; lng: number; order?: number; color?: string }

/** Google Maps anahtarı varsa uygulama içi Google haritası, yoksa OpenStreetMap haritası kullanılır */
export const hasMapsKey = !!(Constants.expoConfig?.extra as { hasMapsKey?: boolean } | undefined)?.hasMapsKey;

const TURKEY = { latitude: 39.0, longitude: 35.2, latitudeDelta: 12, longitudeDelta: 14 };

export function openDirections(points: { lat: number; lng: number }[]) {
  const url = directionsUrl(points);
  if (url) Linking.openURL(url).catch(showError);
}
export function openInGoogleMaps(p: { lat: number; lng: number }) {
  Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`).catch(showError);
}

interface Props {
  points: MapPoint[];
  onPressPoint?: (id: number) => void;
  style?: ViewStyle;
  draggableId?: number;
  onDragEnd?: (lat: number, lng: number) => void;
  /** Bilgi balonunda "Müşteri kartı" düğmesi gösterilsin mi */
  showOpenButton?: boolean;
}

export function RouteMap(props: Props) {
  return hasMapsKey ? <GoogleRouteMap {...props} /> : <OsmRouteMap {...props} />;
}

// ---------------- Google Maps (API anahtarı gerekir) ----------------
function GoogleRouteMap({ points, onPressPoint, style, draggableId, onDragEnd }: Props) {
  const ref = useRef<MapView>(null);
  const fit = () => {
    if (!ref.current || !points.length) return;
    if (points.length === 1) {
      ref.current.animateToRegion({ latitude: points[0].lat, longitude: points[0].lng, latitudeDelta: 0.01, longitudeDelta: 0.01 }, 300);
    } else {
      ref.current.fitToCoordinates(points.map((p) => ({ latitude: p.lat, longitude: p.lng })), {
        edgePadding: { top: 60, right: 60, bottom: 60, left: 60 }, animated: true,
      });
    }
  };
  useEffect(() => { const t = setTimeout(fit, 400); return () => clearTimeout(t); }, [points.map((p) => `${p.id}:${p.lat},${p.lng}`).join('|')]);

  return (
    <MapView
      ref={ref}
      provider={PROVIDER_GOOGLE}
      style={[{ borderRadius: 12, overflow: 'hidden' }, style]}
      initialRegion={points[0] ? { latitude: points[0].lat, longitude: points[0].lng, latitudeDelta: 0.05, longitudeDelta: 0.05 } : TURKEY}
      showsUserLocation
      showsMyLocationButton
      onMapReady={fit}
    >
      {points.map((p) => (
        <Marker
          key={p.id}
          coordinate={{ latitude: p.lat, longitude: p.lng }}
          title={p.order ? `${p.order}. ${p.title}` : p.title}
          description={p.subtitle}
          pinColor={p.color ?? C.primary}
          draggable={draggableId === p.id}
          onDragEnd={(e) => onDragEnd?.(e.nativeEvent.coordinate.latitude, e.nativeEvent.coordinate.longitude)}
          onCalloutPress={() => (onPressPoint ? onPressPoint(p.id) : openDirections([p]))}
        />
      ))}
    </MapView>
  );
}

// ---------------- OpenStreetMap (Leaflet, anahtar gerektirmez) ----------------
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function buildHtml(points: MapPoint[], draggableId: number | undefined, showOpen: boolean): string {
  const data = points.map((p) => ({
    id: p.id, lat: p.lat, lng: p.lng, order: p.order ?? null, color: p.color ?? C.primary,
    title: esc(p.title), subtitle: esc(p.subtitle ?? ''),
  }));
  return `<!doctype html><html><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css">
<style>
html,body,#map{height:100%;margin:0;padding:0;background:#e8ecf1;font-family:-apple-system,Roboto,sans-serif}
.pop b{font-size:15px;color:#16202E}.pop div{color:#647084;font-size:13px;margin:2px 0 8px}
.pop button{display:block;width:100%;border:0;border-radius:8px;padding:9px 10px;margin-top:5px;font-weight:700;font-size:14px}
.p{background:#1F5EDB;color:#fff}.s{background:#E6EEFD;color:#1F5EDB}
#err{display:none;position:absolute;inset:0;align-items:center;justify-content:center;text-align:center;padding:20px;color:#647084}
</style></head><body><div id="map"></div><div id="err">Harita yüklenemedi. İnternet bağlantınızı kontrol edin.</div>
<script src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js"></script>
<script>
var pts=${JSON.stringify(data)},dragId=${draggableId ?? 'null'},showOpen=${showOpen ? 'true' : 'false'};
function send(m){window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify(m))}
if(!window.L){document.getElementById('err').style.display='flex'}else{
var map=L.map('map',{zoomControl:true,attributionControl:true});
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap'}).addTo(map);
var b=[];
pts.forEach(function(p){
  var label=p.order?String(p.order):'';
  // Damla şeklindeki işaretin sivri ucu (15,39) tam koordinata oturur
  var icon=L.divIcon({className:'',iconSize:[30,40],iconAnchor:[15,39],popupAnchor:[0,-36],html:'<svg width="30" height="40" viewBox="0 0 30 40" style="display:block"><path d="M15 39C15 39 2 24 2 14.5a13 13 0 0 1 26 0C28 24 15 39 15 39Z" fill="'+p.color+'" stroke="#fff" stroke-width="2"/>'+(label?'<text x="15" y="19" text-anchor="middle" font-size="13" font-weight="800" font-family="sans-serif" fill="#fff">'+label+'</text>':'<circle cx="15" cy="14.5" r="4.5" fill="#fff"/>')+'</svg>'});
  var m=L.marker([p.lat,p.lng],{icon:icon,draggable:p.id===dragId}).addTo(map);
  var html='<div class="pop"><b>'+(p.order?p.order+'. ':'')+p.title+'</b>'+(p.subtitle?'<div>'+p.subtitle+'</div>':'<div></div>')+
    '<button class="p" onclick="send({type:\\'nav\\',lat:'+p.lat+',lng:'+p.lng+'})">Yol tarifi al</button>'+
    '<button class="s" onclick="send({type:\\'gmaps\\',lat:'+p.lat+',lng:'+p.lng+'})">Google Maps\\'te göster</button>'+
    (showOpen?'<button class="s" onclick="send({type:\\'open\\',id:'+p.id+'})">Müşteri kartını aç</button>':'')+'</div>';
  m.bindPopup(html);
  if(p.id===dragId){m.on('dragend',function(e){var ll=e.target.getLatLng();send({type:'drag',lat:ll.lat,lng:ll.lng})})}
  b.push([p.lat,p.lng]);
});
// Harita alanının gerçek boyutu bilinmeden yakınlaştırma yapılmasın (yoksa döşemeler ile işaretler kayar);
// boyut her değiştiğinde yeniden hesapla ve noktaları ortala
var el=document.getElementById('map'),lw=0,lh=0,rt;
function fit(){if(b.length===1){map.setView(b[0],16,{animate:false})}else if(b.length){map.fitBounds(b,{padding:[40,40],maxZoom:16,animate:false})}else{map.setView([39,35.2],5,{animate:false})}}
function refresh(){var w=el.clientWidth,h=el.clientHeight;if(!w||!h)return;map.invalidateSize(false);if(w!==lw||h!==lh){lw=w;lh=h;fit()}}
map.setView(b[0]||[39,35.2],b.length?12:5,{animate:false});
if(window.ResizeObserver){new ResizeObserver(function(){clearTimeout(rt);rt=setTimeout(refresh,100)}).observe(el)}
window.addEventListener('resize',refresh);document.addEventListener('visibilitychange',refresh);
[0,300,1000].forEach(function(ms){setTimeout(refresh,ms)});
}
</script></body></html>`;
}

function OsmRouteMap({ points, onPressPoint, style, draggableId, onDragEnd, showOpenButton = true }: Props) {
  const key = points.map((p) => `${p.id}:${p.lat},${p.lng}:${p.order ?? ''}:${p.color ?? ''}`).join('|');
  // Sürüklenebilir haritada işaretin konumu değişince haritayı yeniden kurmayalım (kullanıcının yakınlaştırması kaybolmasın)
  const stableKey = draggableId !== undefined ? String(points.length) : key;
  const html = useMemo(() => buildHtml(points, draggableId, showOpenButton && !!onPressPoint), [stableKey, draggableId, showOpenButton, !!onPressPoint]);

  const onMessage = (e: WebViewMessageEvent) => {
    try {
      const m = JSON.parse(e.nativeEvent.data) as { type: string; lat?: number; lng?: number; id?: number };
      if (m.type === 'nav' && m.lat != null && m.lng != null) openDirections([{ lat: m.lat, lng: m.lng }]);
      else if (m.type === 'gmaps' && m.lat != null && m.lng != null) openInGoogleMaps({ lat: m.lat, lng: m.lng });
      else if (m.type === 'open' && m.id != null) onPressPoint?.(m.id);
      else if (m.type === 'drag' && m.lat != null && m.lng != null) onDragEnd?.(m.lat, m.lng);
    } catch { /* yok say */ }
  };

  return (
    <View style={[{ borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: C.border, backgroundColor: '#e8ecf1' }, style]}>
      <WebView
        key={stableKey}
        originWhitelist={['*']}
        source={{ html, baseUrl: 'https://satistakip.app/' }}
        onMessage={onMessage}
        javaScriptEnabled
        domStorageEnabled
        setSupportMultipleWindows={false}
        // Harita içinden başka sayfaya gidilmesin; dış bağlantılar telefonun uygulamasında açılsın
        onShouldStartLoadWithRequest={(req) => {
          if (req.url.startsWith('https://satistakip.app') || req.url === 'about:blank') return true;
          Linking.openURL(req.url).catch(() => undefined);
          return false;
        }}
        style={{ flex: 1, backgroundColor: 'transparent' }}
      />
    </View>
  );
}
