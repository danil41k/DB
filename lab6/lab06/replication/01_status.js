// Стан набору реплік rs0
load("/lab06/lib/common.js");
title("Крок 18.1. Стан набору реплік rs0");
const st = rs.status();
const primary = st.members.find(m => m.stateStr === "PRIMARY");
tbl(st.members.map(m => ({
  node: m.name, state: m.stateStr, health: m.health, priority: rs.conf().members.find(c => c.host === m.name).priority,
  "відставання, с": primary && m.optimeDate ? (primary.optimeDate - m.optimeDate) / 1000 : "",
  uptime_s: m.uptime
})));
print("Набір: " + st.set + ", первинний вузол: " + (primary ? primary.name : "немає") +
      ", більшість для запису: " + st.majorityVoteCount + " з " + st.members.length);
