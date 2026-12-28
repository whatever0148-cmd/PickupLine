'use strict';
const Pickup = (() => {
  const consent = 'PickupLine uses AI. Twilio will transcribe speech. We keep confirmed assignments in memory. Do not give personal details. Press 1 to agree or hang up.';
  const greeting = 'Which area, North or South? How many boxes can you carry, and what time today, two or four PM? Say stop to exit.';
  function board() {
    return [
      ['North', 2, 2, 'Maple Bakery', 'Hill Pantry'],
      ['North', 4, 4, 'Oak Market', 'Hill Pantry'],
      ['South', 1, 2, 'Pine Cafe', 'Lake Pantry'],
      ['South', 3, 4, 'Elm Grocer', 'Lake Pantry']
    ].map(([area, boxes, hour, from, to], i) =>
      ({area, boxes, hour, from, to, id: 21+i, claimed:false}));
  }
  function call(jobs, onClaim = () => {}) {
    let area, capacity, hour, offer, receipt, done = false;
    return function turn(input, interrupted = false) {
      const s = input.toLowerCase().replace(/[.,!?]/g,'').trim();
      const stop = /\b(stop|quit|cancel|goodbye)\b/.test(s);
      if (done) {
        if (stop) receipt = undefined;
        if (receipt && (interrupted || /^(repeat|repeat please|say that again)$/.test(s))) return receipt;
        return 'Session finished. Please hang up.';
      }
      // Keep the caller's details but require a new offer before accepting a yes.
      if (interrupted) offer = undefined;
      if (stop) {
        done = true;
        return 'No assignment made. Goodbye. Please hang up.';
      }
      if (offer && /^(yes|yes please|confirm|yes confirm|book it)$/.test(s)) {
        if (!offer.claimed) {
          offer.claimed = done = true;
          onClaim(offer);
          receipt = 'Confirmed. Give pickup number '+offer.id+' at '+offer.from+
            ' at '+hour+' PM today. Deliver to '+offer.to+'. Thank you. Please hang up.';
          return receipt;
        }
        offer = undefined;
        return 'Another volunteer took that pickup. Try another time or say stop.';
      }
      if (/^(no|restart|start over|reset)$/.test(s)) {
        area = capacity = hour = offer = undefined;
        return greeting;
      }
      const digits = s.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g,
        w => ' zero one two three four five six seven eight nine ten'.trim().split(' ').indexOf(w));
      const zone = s.match(/\b(north|south)\b/);
      const boxes = digits.match(/\b(\d+)\s*(?:boxes|box)\b/);
      const time = digits.match(/\b(\d+)(?::00)?\s*p\s*m\b/) ||
        digits.match(/\bat (\d+)$/);
      if (zone) area = zone[1];
      if (boxes) capacity = Number(boxes[1]);
      if (time) hour = Number(time[1]);
      if (/^\d+$/.test(digits)) {
        if (!capacity) capacity = Number(digits);
        else if (!hour) hour = Number(digits);
      }
      if (offer && !zone && !boxes && !time) return 'Say confirm, change a detail, or say restart.';
      offer = undefined;
      if (!area) return 'Which area, North or South?';
      if (!capacity) return 'How many boxes can you carry?';
      if (![2,4].includes(hour)) {
        hour = undefined;
        return 'Can you collect at two or four PM today?';
      }
      offer = jobs.find(j => !j.claimed && j.area.toLowerCase() === area &&
        j.boxes <= capacity && j.hour === hour);
      if (!offer) return 'No open pickup fits. Change your area, box count or time, or say stop.';
      return offer.from+' in '+offer.area+', '+offer.boxes+(offer.boxes===1?' box':' boxes')+
        ' at '+hour+' PM today, to '+offer.to+'. Say confirm, change a detail, or say restart.';
    };
  }
  return {board,call,greeting,consent};
})();
if (typeof module !== 'undefined') module.exports = Pickup;
