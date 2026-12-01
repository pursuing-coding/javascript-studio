// This function is also included in the learner's standalone app.js.
export function startBoxOffice(stage, storage, shows = [
  { id: "ferry", title: "末班渡轮", start: 1115, price: 28 },
  { id: "roof", title: "天台来信", start: 1170, price: 32 },
  { id: "rain", title: "雨后的街灯", start: 1265, price: 24 }
]) {
  const byId = id => document.getElementById(id);
  const menu = byId("menu");
  const quantity = byId("quantity");
  const list = byId("tickets");
  const landscape = document.querySelector(".landscape");
  let show = shows[0];
  let issued = 0;
  // In the saving lesson, restoration is still supplied by the studio. The
  // following lesson replaces it with the learner's own restoreTickets.
  let restored = [];
  if (stage >= 12) {
    restored = restoreTickets(storage);
  } else if (stage === 11) {
    try { restored = JSON.parse(storage.getItem("tickets")); }
    catch { restored = []; }
  }
  const tickets = Array.isArray(restored) ? restored.filter(ticket =>
    ticket && typeof ticket.title === "string" && typeof ticket.time === "string" &&
    Number.isInteger(ticket.count) && ticket.count > 0 && Number.isFinite(ticket.total)
  ) : [];
  byId("menuField").hidden = stage < 4;
  byId("qtyField").hidden = byId("bill").hidden = stage < 6;
  byId("issue").hidden = stage < 8;
  byId("wallet").hidden = stage < 10;
  byId("handover").hidden = stage < 13;
  lightSign(byId("sign"));
  document.title = byId("sign").textContent + " · 售票窗口";

  function render(normalizeQuantity = true) {
    landscape.dataset.print = show.id;
    const count = stage >= 7 ? seatCount(quantity.value) : Number(quantity.value);
    if (stage >= 7 && normalizeQuantity) quantity.value = count;
    if (stage >= 2) showTitle(byId("film"), show);
    if (stage >= 3) byId("time").textContent = clock(show.start);
    if (stage >= 6) byId("amount").textContent = "¥" + totalPrice(show.price, count);
  }
  function issueOne() {
    issued++;
    if (stage < 9) {
      byId("receipt").textContent = "已出票 " + issued + " 次";
      return;
    }
    const ticket = makeTicket(show, seatCount(quantity.value));
    tickets.push(ticket);
    byId("receipt").textContent = ticket.title + " · " + ticket.count + " 张 · ¥" + ticket.total;
    if (stage >= 10) {
      appendTicket(list, ticket);
      byId("empty").hidden = list.children.length > 0;
    }
    if (stage >= 11) saveTickets(storage, tickets);
  }

  function displayShow(nextShow) {
    show = nextShow;
    render();
  }
  if (stage >= 4) listShows(menu, shows);
  if (stage >= 5) onShowChange(menu, id => displayShow(shows.find(item => item.id === id) || shows[0]));
  quantity.addEventListener("input", () => render(false));
  quantity.addEventListener("change", () => render());
  if (stage >= 8) onIssue(byId("issue"), issueOne);
  if (stage >= 11) {
    tickets.forEach(ticket => appendTicket(list, ticket));
    byId("empty").hidden = list.children.length > 0;
  }
  if (stage >= 13 && typeof setupReport === "function") {
    setupReport(() => tickets.slice());
  }
  render();
  return displayShow;
}
