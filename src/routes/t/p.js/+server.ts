import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url }) => {
	const initialKey = (url.searchParams.get('k') ?? '').replace(/[^a-zA-Z0-9_-]/g, '');
	const origin = url.origin;

	const script = `(function(w,d){
  if(w.__okeoPixelLoaded) return;
  w.__okeoPixelLoaded = true;
  var cs = d.currentScript || (function(){
    var s = d.getElementsByTagName('script');
    for(var i=s.length-1;i>=0;i--){
      if(s[i].src && s[i].src.indexOf('/t/p.js')!==-1) return s[i];
    }
    return null;
  })();
  var siteKey = (cs && cs.getAttribute('data-key')) || ${JSON.stringify(initialKey)};
  var cookieDomain = (cs && cs.getAttribute('data-cookie-domain')) || '';
  var captureForms = cs && cs.getAttribute('data-capture-forms') === 'true';
  var endpoint = ${JSON.stringify(origin)} + '/api/t/event';
  var COOKIE = '_okeo_attr';

  function readCookie(name){
    var m = d.cookie.match(new RegExp('(?:^|; )' + name.replace(/([.$?*|{}()\\[\\]\\\\/+^])/g,'\\\\$1') + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  }

  function writeCookie(name, val, days){
    var exp = new Date(Date.now() + days * 864e5).toUTCString();
    var c = name + '=' + encodeURIComponent(val) + '; expires=' + exp + '; path=/; SameSite=Lax';
    if(cookieDomain) c += '; domain=' + cookieDomain;
    if(w.location && w.location.protocol === 'https:') c += '; Secure';
    d.cookie = c;
  }

  function getAttr(){
    try {
      var raw = readCookie(COOKIE);
      return raw ? JSON.parse(raw) : {};
    } catch(e){
      return {};
    }
  }

  function syncFromUrl(){
    var attr = getAttr();
    var changed = false;
    var sp;
    try { sp = new URLSearchParams(w.location.search || ''); } catch(e){ sp = null; }
    var keys = ['fbclid','gclid','gbraid','wbraid','ttclid','utm_source','utm_medium','utm_campaign','utm_content','utm_term','zrn'];
    if(sp){
      for(var i=0;i<keys.length;i++){
        var k = keys[i];
        var v = sp.get(k);
        if(v && v.trim()){
          attr[k] = v.trim();
          changed = true;
        }
      }
    }
    if(attr.fbclid && !attr.fbc){
      attr.fbc = 'fb.1.' + Date.now() + '.' + attr.fbclid;
      changed = true;
    }
    var fbp = readCookie('_fbp');
    if(fbp && !attr.fbp){ attr.fbp = fbp; changed = true; }
    var zid = readCookie('_zid');
    if(zid && !attr.visitor_id){ attr.visitor_id = zid; changed = true; }
    if(!attr.landing_url && w.location){
      attr.landing_url = w.location.href.slice(0, 480);
      changed = true;
    }
    if(!attr.captured_at && Object.keys(attr).length > 0){
      attr.captured_at = new Date().toISOString();
      changed = true;
    }
    if(changed){
      writeCookie(COOKIE, JSON.stringify(attr), 90);
    }
    return attr;
  }

  var currentAttr = syncFromUrl();

  w.okeoAttribution = function(){
    return syncFromUrl();
  };

  w.okeoTrack = function(eventName, data){
    if(!siteKey || !eventName) return;
    var payload = data && typeof data === 'object' ? data : {};
    var attr = syncFromUrl();
    var clickIds = {};
    if(attr.fbc) clickIds.fbc = attr.fbc;
    if(attr.fbp) clickIds.fbp = attr.fbp;
    if(attr.gclid) clickIds.gclid = attr.gclid;
    if(attr.gbraid) clickIds.gbraid = attr.gbraid;
    if(attr.wbraid) clickIds.wbraid = attr.wbraid;
    if(attr.ttclid) clickIds.ttclid = attr.ttclid;
    var body = {
      siteKey: siteKey,
      eventName: eventName,
      eventId: payload.eventId || ('ok_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10)),
      value: typeof payload.value === 'number' ? payload.value : undefined,
      valueCents: typeof payload.valueCents === 'number' ? payload.valueCents : undefined,
      currency: payload.currency || undefined,
      email: payload.email || undefined,
      phone: payload.phone || undefined,
      firstName: payload.firstName || undefined,
      lastName: payload.lastName || undefined,
      sourceUrl: (w.location && w.location.href) || attr.landing_url || undefined,
      visitorId: attr.visitor_id || undefined,
      clickIds: Object.keys(clickIds).length > 0 ? clickIds : undefined,
      utm: {
        ...(attr.utm_source ? { utm_source: attr.utm_source } : {}),
        ...(attr.utm_medium ? { utm_medium: attr.utm_medium } : {}),
        ...(attr.utm_campaign ? { utm_campaign: attr.utm_campaign } : {})
      }
    };
    try {
      fetch(endpoint, {
        method: 'POST',
        mode: 'cors',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      }).catch(function(){});
    } catch(e){}
  };

  if(captureForms){
    d.addEventListener('submit', function(ev){
      try {
        var form = ev.target;
        if(!form || !form.querySelector) return;
        var emailEl = form.querySelector('input[type="email"], input[name*="email" i]');
        var telEl = form.querySelector('input[type="tel"], input[name*="phone" i], input[name*="whatsapp" i]');
        var email = emailEl && emailEl.value ? emailEl.value.trim() : '';
        var phone = telEl && telEl.value ? telEl.value.trim() : '';
        if(email || phone){
          w.okeoTrack('Lead', { email: email || undefined, phone: phone || undefined });
        }
      } catch(e){}
    }, true);
  }
})(window, document);`;

	return new Response(script, {
		status: 200,
		headers: {
			'content-type': 'application/javascript; charset=utf-8',
			'cache-control': 'public, max-age=300',
			'access-control-allow-origin': '*'
		}
	});
};
