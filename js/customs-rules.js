// Customs clearance data rules for /customs-clearance-data/.
//
// Shared by the page (js/customs-clearance.js, loaded as a plain <script>) and
// the Pages Function (functions/api/customs-clearance.js, bundled by
// wrangler). One copy of the rules means the browser and the server cannot
// disagree about what a valid submission is.
//
// Each country lists the ID documents its customs accept for a personal
// courier import. A document has a normalizer (strip spaces, dots, dashes,
// upper-case) and a validator that runs on the normalized value; check-digit
// formats (CPF, RUT) are verified, not just pattern-matched.

(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ikCustomsRules = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  function str(v) { return String(v == null ? '' : v); }
  function compact(v) { return str(v).toUpperCase().replace(/[\s.\-]/g, ''); }

  // Chile RUT: body digits + mod-11 check digit (0-9 or K).
  function rutOk(v) {
    var m = /^(\d{7,8})([0-9K])$/.exec(v);
    if (!m) return false;
    var sum = 0, mul = 2;
    for (var i = m[1].length - 1; i >= 0; i--) {
      sum += (+m[1][i]) * mul;
      mul = mul === 7 ? 2 : mul + 1;
    }
    var r = 11 - (sum % 11);
    var dv = r === 11 ? '0' : r === 10 ? 'K' : String(r);
    return dv === m[2];
  }
  function rutFormat(v) {
    var body = v.slice(0, -1), dv = v.slice(-1);
    return body.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '-' + dv;
  }

  // Brazil CPF: 9 digits + two mod-11 check digits; all-same-digit is invalid.
  function cpfOk(v) {
    if (!/^\d{11}$/.test(v) || /^(\d)\1{10}$/.test(v)) return false;
    for (var t = 9; t < 11; t++) {
      var sum = 0;
      for (var i = 0; i < t; i++) sum += (+v[i]) * (t + 1 - i);
      var d = (sum * 10) % 11 % 10;
      if (d !== +v[t]) return false;
    }
    return true;
  }
  function cpfFormat(v) { return v.slice(0, 3) + '.' + v.slice(3, 6) + '.' + v.slice(6, 9) + '-' + v.slice(9); }

  var COUNTRIES = {
    IN: {
      name: 'India',
      docs: {
        PAN: {
          label: 'PAN card number',
          placeholder: 'ABCDE1234F',
          hint: '10 characters: 5 letters, 4 digits, 1 letter.',
          test: function (v) { return /^[A-Z]{5}\d{4}[A-Z]$/.test(v); },
        },
      },
      note: 'Indian customs need the recipient’s PAN for every courier import.',
      // Customs-responsibility notice in the local language (English is in the page).
      warning: { lang: 'hi', label: 'हिन्दी', title: 'ध्यान दें:', text: 'प्राप्तकर्ता होने के नाते, अपने देश में पार्सल की कस्टम क्लीयरेंस की ज़िम्मेदारी आपकी है, जिसमें सही जानकारी देना और लागू शुल्क या कर चुकाना शामिल है। हम जहाँ तक हो सके मदद करेंगे, लेकिन अगर पार्सल कस्टम से क्लियर नहीं हो पाता है, तो हम रिफ़ंड नहीं दे पाएँगे।' },
    },
    KR: {
      name: 'South Korea',
      docs: {
        PCCC: {
          label: 'Personal Customs Clearance Code (개인통관고유부호)',
          placeholder: 'P123456789012',
          hint: 'The letter P and 12 digits. Get it free at unipass.customs.go.kr.',
          test: function (v) { return /^P\d{12}$/.test(v); },
        },
      },
      note: 'Korean customs check the code against the name and phone number it was registered with. Enter both exactly as registered, or the parcel can be held or sent back.',
      // Korean customs match the PCCC to the registered name, character for
      // character. Korean nationals registered in Hangul; most foreign
      // residents registered the Latin-letter name on their registration card.
      // Either script is fine, a mix of the two is a typing mistake.
      fullName: {
        label: 'Full name, exactly as registered with your PCCC',
        placeholder: '홍길동 or HONG GILDONG',
        hint: 'Use the name you applied for the code with. Most Korean nationals registered in Korean (한글). If you registered in English, as most foreign residents did, enter it in English with the same capitalization, spacing and word order. Not sure? Look it up at unipass.customs.go.kr or in the 모바일 관세청 app and copy it. 통관부호에 등록된 이름과 똑같이 입력해 주세요.',
        error: 'Enter your name the way it is registered with your PCCC: all in Korean (한글) or all in English letters. 통관부호에 등록된 이름을 한글 또는 영문으로 입력해 주세요.',
        confirm: 'I have checked that this name and phone number match the ones registered with my PCCC, character for character. 개인통관고유부호에 등록된 이름, 전화번호와 정확히 일치함을 확인했습니다.',
        confirmError: 'Please check your registered name and phone number and tick the box. Details that do not match can delay your parcel or send it back. 등록된 이름과 전화번호를 확인한 뒤 체크해 주세요.',
        test: function (v) {
          return /^[\uAC00-\uD7A3]+( [\uAC00-\uD7A3]+)*$/.test(v) || /^[A-Za-z][A-Za-z .'\-]*$/.test(v);
        },
      },
      // Customs check the phone number registered with the PCCC too. Stored as
      // national digits (01012345678); +82 10... is folded into the same form.
      phone: {
        label: 'Phone number registered with your PCCC (휴대폰 번호)',
        placeholder: '010-1234-5678',
        hint: 'Customs check the name, phone number and code together, so this must be the number on your PCCC record. Changed your number since you applied? Update it at unipass.customs.go.kr first. 통관부호에 등록된 전화번호와 같아야 합니다.',
        error: 'Enter the Korean phone number registered with your PCCC, for example 010-1234-5678. 통관부호에 등록된 전화번호를 입력해 주세요.',
        normalize: function (raw) {
          var d = str(raw).replace(/[\s.\-()]/g, '');
          if (/^\+?82/.test(d)) d = '0' + d.replace(/^\+?82/, '').replace(/^0/, '');
          return d;
        },
        test: function (v) { return /^0\d{8,10}$/.test(v); },
      },
      // Customs-responsibility notice in the local language (English is in the page).
      warning: { lang: 'ko', label: '한국어', title: '안내:', text: '수취인께서는 거주 국가의 통관 절차를 직접 책임지셔야 하며, 여기에는 정확한 정보 제공과 관세·세금 납부가 포함됩니다. 저희도 가능한 범위에서 기꺼이 도와드리겠지만, 통관되지 않은 소포는 환불해 드리기 어렵습니다.' },
    },
    BR: {
      name: 'Brazil',
      docs: {
        CPF: {
          label: 'CPF',
          placeholder: '123.456.789-09',
          hint: '11 digits.',
          test: cpfOk,
          format: cpfFormat,
        },
      },
      note: 'Brazilian customs (Receita Federal) need the recipient’s CPF on every international parcel.',
      // Customs-responsibility notice in the local language (English is in the page).
      warning: { lang: 'pt-BR', label: 'Português', title: 'Atenção:', text: 'como destinatário, você é responsável pelo desembaraço aduaneiro da encomenda no seu país, incluindo informar dados corretos e pagar os impostos e taxas aplicáveis. Teremos prazer em ajudar no que for possível, mas não podemos oferecer reembolso se a encomenda não for liberada pela alfândega.' },
    },
    MX: {
      name: 'Mexico',
      docs: {
        RFC: {
          label: 'RFC',
          placeholder: 'GODE561231GR8',
          hint: '13 characters for an individual, 12 for a company.',
          test: function (v) { return /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(v); },
        },
      },
      note: 'Mexican customs (SAT) need the recipient’s RFC.',
      // Customs-responsibility notice in the local language (English is in the page).
      warning: { lang: 'es', label: 'Español', title: 'Importante:', text: 'como destinatario, eres responsable del despacho aduanero de tu paquete en tu país, lo que incluye proporcionar datos correctos y pagar los aranceles o impuestos que correspondan. Con gusto te ayudaremos en lo que podamos, pero no podemos ofrecer un reembolso si el paquete no logra pasar la aduana.' },
    },
    CL: {
      name: 'Chile',
      docs: {
        RUT: {
          label: 'RUT / RUN',
          placeholder: '12.345.678-5',
          hint: 'With the check digit after the dash.',
          test: rutOk,
          format: rutFormat,
        },
      },
      note: 'Chilean customs (Aduana) need the recipient’s RUT on every courier import.',
      // Customs-responsibility notice in the local language (English is in the page).
      warning: { lang: 'es', label: 'Español', title: 'Importante:', text: 'como destinatario, eres responsable del despacho aduanero de tu paquete en tu país, lo que incluye proporcionar datos correctos y pagar los aranceles o impuestos que correspondan. Con gusto te ayudaremos en lo que podamos, pero no podemos ofrecer un reembolso si el paquete no logra pasar la aduana.' },
    },
    ID: {
      name: 'Indonesia',
      docs: {
        NPWP: {
          label: 'NPWP',
          placeholder: '12.345.678.9-012.345',
          hint: '15 digits, or the 16-digit NPWP that matches your NIK.',
          test: function (v) { return /^\d{15,16}$/.test(v); },
        },
      },
      note: 'Indonesian customs (Bea Cukai) need the recipient’s NPWP.',
      // Customs-responsibility notice in the local language (English is in the page).
      warning: { lang: 'id', label: 'Bahasa Indonesia', title: 'Perhatian:', text: 'sebagai penerima, Anda bertanggung jawab atas proses bea cukai paket di negara Anda, termasuk memberikan data yang benar dan membayar bea masuk atau pajak yang berlaku. Kami dengan senang hati membantu sebisa mungkin, tetapi kami tidak dapat memberikan pengembalian dana jika paket tidak lolos bea cukai.' },
    },
  };

  // PledgeBox shows the ID as "PBID" followed by letters/digits.
  function normalizePledgeboxId(raw) { return compact(raw); }
  function validPledgeboxId(v) { return /^PBID[A-Z0-9]{3,24}$/.test(v); }

  function validEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 254; }

  function cleanName(raw) { return str(raw).replace(/\s+/g, ' ').trim(); }

  // Validates and normalizes one submission. Returns
  //   { ok: true, value: {...} }  or  { ok: false, errors: { field: message } }
  function validate(input) {
    input = input || {};
    var errors = {};
    var country = str(input.country).toUpperCase();
    var c = COUNTRIES[country];
    if (!c) return { ok: false, errors: { country: 'Choose your country.' } };

    var pbid = normalizePledgeboxId(input.pledgebox_id);
    if (!validPledgeboxId(pbid)) errors.pledgebox_id = 'Enter your PledgeBox ID. It starts with PBID.';

    var email = str(input.email).trim();
    if (!validEmail(email)) errors.email = 'Enter a valid email address.';

    var name = cleanName(input.full_name);
    if (name.length < 2 || name.length > 120) errors.full_name = 'Enter your full name as it appears on the document.';
    else if (c.fullName && !c.fullName.test(name)) errors.full_name = c.fullName.error;
    if (c.fullName && c.fullName.confirm && input.name_confirmed !== true) errors.name_confirmed = c.fullName.confirmError;

    var phone = '';
    if (c.phone) {
      phone = c.phone.normalize(input.phone);
      if (!c.phone.test(phone)) errors.phone = c.phone.error;
    }

    var docKeys = Object.keys(c.docs);
    var docType = str(input.id_type).toUpperCase() || (docKeys.length === 1 ? docKeys[0] : '');
    var doc = c.docs[docType];
    var idNumber = compact(input.id_number);
    if (!doc) {
      errors.id_type = 'Choose a document type.';
    } else if (!doc.test(idNumber)) {
      errors.id_number = 'This does not look like a valid ' + doc.label.replace(/ \(.*\)$/, '') + '. ' + doc.hint;
    } else if (doc.format) {
      idNumber = doc.format(idNumber);
    }


    if (Object.keys(errors).length) return { ok: false, errors: errors };
    return {
      ok: true,
      value: {
        country: country,
        pledgebox_id: pbid,
        email: email,
        full_name: name,
        phone: phone,
        id_type: docType,
        id_number: idNumber,
      },
    };
  }

  return {
    COUNTRIES: COUNTRIES,
    validate: validate,
    rutOk: rutOk,
    normalizePledgeboxId: normalizePledgeboxId,
    validPledgeboxId: validPledgeboxId,
    cpfOk: cpfOk,
  };
});
