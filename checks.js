// Run inside an isolated copy of the actual ticket window. Return the first unmet behaviour.
export function checkLesson(stage, template) {
  const data = new Map();
  const storage = {
    getItem(key) { return data.get(key) ?? null; },
    setItem(key, value) { data.set(key, String(value)); }
  };
  const shows = [
    {id: "dawn", title: "晨雾", start: 545, price: 17},
    {id: "night", title: "夜车", start: 1210, price: 31}
  ];
  const el = id => document.getElementById(id);
  const mount = () => {
    document.querySelector("main").innerHTML = template;
    startBoxOffice(stage, storage, shows);
  };
  const change = (id, value) => {
    el(id).value = value;
    el(id).dispatchEvent(new Event("change", {bubbles:true}));
  };
  const last = () => el("tickets").lastElementChild;
  function expect(ok, message) {
    if (!ok) {
      const error = new Error(message);
      error.name = "LessonMismatch";
      throw error;
    }
  }
  function matchesTotals(text, count, amount) {
    const seats = text.match(/([+-]?\d+(?:\.\d+)?)\s*张/);
    const money = text.match(/[¥￥]\s*([+-]?\d+(?:\.\d+)?)|([+-]?\d+(?:\.\d+)?)\s*元/);
    return seats && money && Number(seats[1]) === count && Number(money[1] ?? money[2]) === amount;
  }
  mount();
  switch (stage) {
    case 1: {
      const name = el("sign").textContent.trim();
      expect(name && name !== "待开场", "招牌还在等一个名字。请把「待开场」换成你取的名字。");
      break;
    }
    case 2: {
      const firstTitle = el("film").textContent;
      showTitle(el("film"), shows[1]);
      const nextTitle = el("film").textContent;
      const printed = nextTitle.length > 45 ? nextTitle.slice(0, 45) + "…" : nextTitle;
      expect(firstTitle || nextTitle, "节目单里有片名，票面却是空的。先找到接收文字的 label，再检查等号右边取到了什么。");
      expect(firstTitle !== "show.title" || nextTitle !== "show.title", "两张票都印出了 show.title 这串字。引号会保留里面的字符；去掉引号，点号才会从 show 里读取 title 属性。");
      expect(firstTitle !== nextTitle, "试映依次给了「晨雾」和「夜车」，两张票却都印了「" + printed + "」。固定文字只会重复；换场时，从这次传入的 show 里读片名。");
      expect(firstTitle === shows[0].title && nextTitle === shows[1].title, "两张票应分别印出「晨雾」和「夜车」。检查写到票上的文字是否和传入的片名一致。");
      const renamed = {...shows[1], title: "周日加映"};
      showTitle(el("film"), renamed);
      expect(el("film").textContent === renamed.title, "同一个场次改名为「周日加映」，票面也要更新。片名以这次收到的 title 属性为准。");
      break;
    }
    case 3:
      expect(el("time").textContent === "09:05", "给窗口 545 分钟，票上应是 09:05。现在显示「" + el("time").textContent + "」。");
      expect(clock(0) === "00:00" && clock(1439) === "23:59", "再检查午夜和一天的最后一分钟。");
      break;
    case 4: {
      const options = Array.from(el("menu").options);
      expect(options.length === shows.length, "每个场次应对应一个菜单选项。");
      expect(options.every((o,i) => o.value === shows[i].id && o.textContent === shows[i].title), "逐项核对选项顺序、片名和 value。");
      const extra = { id: "last", title: shows[1].title, start: 1410, price: 24 };
      const schedule = [shows[1], extra, shows[0]];
      const menu = document.createElement("select");
      listShows(menu, schedule);
      expect(menu.options.length === schedule.length, "三场放映中有两场同名，时间和编号不同。菜单依然需要三个选项。");
      expect(schedule.every((show, i) => menu.options[i].value === show.id && menu.options[i].textContent === show.title), "换了片单和顺序，选项的编号和片名也要跟着变。");
      break;
    }
    case 5: {
      change("menu", "night");
      expect(el("film").textContent === "夜车", "换到第二场后，票面仍未显示「夜车」。");
      change("menu", "dawn");
      expect(el("film").textContent === "晨雾", "切回第一场也要更新票面。");
      const menu = document.createElement("select");
      listShows(menu, shows);
      const choices = [];
      onShowChange(menu, id => choices.push(id));
      expect(choices.length === 0, "刚打开菜单就调用了 choose。等观众换场时再读所选编号。");
      for (const show of [...shows].reverse()) {
        menu.value = show.id;
        menu.dispatchEvent(new Event("change", {bubbles:true}));
      }
      expect(choices.length === 2 && choices[0] === "night" && choices[1] === "dawn", "换了两次场，应依次交给 choose 两个编号，每次只调用一次。");
      break;
    }
    case 6:
      change("quantity", "3");
      expect(el("amount").textContent === "¥51", "17 元的票买 3 张应是 ¥51。窗口现在显示「" + el("amount").textContent + "」。");
      change("menu", "night");
      expect(el("amount").textContent === "¥93" && totalPrice(0,2) === 0, "换场后用新单价计算，免费场应返回数字 0。");
      expect(totalPrice(14, 2) === 28, "14 元买两张，函数应返回数字 28。窗口会负责加上货币符号，下一单还要用这个数做加法。");
      break;
    case 7:
      for (const [input, count] of [["",1],["99",4],["2.9",2],["-2",1],["3",3]]) {
        change("quantity", input);
        expect(el("quantity").value === String(count), "输入「" + input + "」应得到 " + count + " 张。");
      }
      expect(seatCount("abc") === 1, "无法读成数字的输入按 1 张处理。");
      expect(seatCount("2.9") === 2, "张数在输入框里显示为 2，交给下一步计算的也应是数字 2。字符串和数字相加会拼成文字。");
      break;
    case 8:
      expect(!el("receipt").textContent, "窗口刚打开时就出票了，把调用放到点击时。");
      el("issue").click();
      expect(el("receipt").textContent === "已出票 1 次", "第一次点出票就应记录 1 次。检查按钮有没有在这次点击时调用一次 issue。");
      el("issue").click();
      expect(el("receipt").textContent === "已出票 2 次", "连点两次，窗口应记录恰好两次出票。");
      break;
    case 9: {
      const ticket = makeTicket(shows[0], 3);
      expect(ticket && typeof ticket === "object", "先用 return 交回一个对象。它要装下片名、时间、张数和票款。");
      expect(ticket.title === "晨雾", "票上的 title 应当是传入的片名「晨雾」。");
      expect(ticket.count === 3, "这次买了 3 张，count 应保留数字 3。");
      expect(ticket.time === "09:05", "这场从零点算起是 545 分钟。票上的 time 应是 clock 换算后的「09:05」。");
      expect(ticket.total === 51, "这场每张 17 元，买 3 张。total 应是整单票款，数值为 51。");
      change("menu", "night"); change("quantity", "2"); el("issue").click();
      expect(el("receipt").textContent === "夜车 · 2 张 · ¥62", "第二场买两张时，片名、数量和票款要相符。");
      expect(ticket.title === "晨雾" && ticket.total === 51 && ticket.count === 3 && ticket.time === "09:05", "切换到第二场后，第一张票的信息变了。每次出票都要留下独立的对象。");
      break;
    }
    case 10: {
      el("issue").click(); change("menu","night"); change("quantity","2"); el("issue").click();
      const rows = Array.from(el("tickets").children);
      expect(rows.length === 2 && rows.every(row => row.tagName === "LI"), "两次出票应留下两条独立的 li。");
      for (const [i, show] of shows.entries()) {
        const count = i + 1;
        const time = clock(show.start);
        const text = rows[i].textContent;
        expect(text.includes(show.title) && text.includes(time), "第 " + count + " 张票根应写上「" + show.title + "」和 " + time + "。");
        expect(matchesTotals(text.replace(show.title, "").replace(time, ""), count, show.price * count),
          "「" + show.title + "」这一单应显示 " + count + " 张、¥" + show.price * count + "。核对张数和整单票款。");
      }
      break;
    }
    case 11: {
      el("issue").click(); change("menu","night"); el("issue").click();
      const text = storage.getItem("tickets");
      expect(text !== null, "出了两张票，tickets 键里还是空的。核对保存时使用的键名。");
      let saved;
      try { saved = JSON.parse(text); }
      catch { expect(false, "票夹已经写入，但存下的文字不能还原成数组。用 JSON.stringify 转换整个票夹，再写入存储。"); }
      expect(Array.isArray(saved) && saved.length === 2, "出了两张票，读回的数组应保留两条记录。");
      expect(shows.every((show, i) => saved[i]?.title === show.title && saved[i]?.total === show.price
        && saved[i]?.count === 1 && saved[i]?.time === clock(show.start)), "读回的每张票都要保留原来的片名、时间、张数和票款。");
      break;
    }
    case 12:
      expect(el("tickets").children.length === 0, "首次打开应显示空票夹。");
      change("menu","night"); el("issue").click(); mount();
      expect(el("tickets").children.length === 1 && last().textContent.includes("夜车"), "重新开门后，上次购买的电影票应回到票夹。");
      change("quantity", "3"); el("issue").click(); mount();
      const records = restoreTickets(storage);
      expect(Array.isArray(records) && records.length === 2 && [shows[1], shows[0]].every((show, i) => {
        const order = records[i];
        const count = i === 0 ? 1 : 3;
        return order?.title === show.title && order.time === clock(show.start) &&
          order.count === count && order.total === count * show.price;
      }), "隔天又买一单，刷新后两笔订单都要保留原来的片名、时间、张数和票款。");
      for (const [value, feedback] of [
        [null, "首次打开时读到 null。这时应返回空数组，票夹才能接收第一张票。"],
        ["broken", "存储里的文字已经损坏。解析失败时要能返回空数组。"],
        ["{}", "这份数据能解析，但得到的是对象。票夹需要数组，遇到其他类型就返回空数组。"],
        ["false", "这份数据能解析，但得到的是布尔值。请检查解析结果是不是数组。"]
      ]) {
        if (value === null) data.clear(); else storage.setItem("tickets",value);
        let restored;
        try { restored = restoreTickets(storage); }
        catch (error) {
          if (value === "broken" && error instanceof SyntaxError) expect(false, feedback);
          throw error;
        }
        expect(Array.isArray(restored) && restored.length === 0, feedback);
      }
      break;
    case 13: {
      expect(typeof setupReport === "function", "先声明 setupReport(getTickets)，这样窗口才能找到你写的入口。");
      const readReport = () => {
        el("report").click();
        return el("summary").textContent.trim();
      };
      const hasTotals = (count, amount) => matchesTotals(readReport(), count, amount);
      expect(!el("summary").textContent.trim(), "值班员点击之前，小结区域应留空。");
      expect(readReport() === "暂无出票", "打开空票夹，点击小结，应显示「暂无出票」。");
      change("quantity", "2"); el("issue").click();
      expect(hasTotals(2, 34), "同一单买两张 17 元的票，应该是 2 张、34 元。");
      change("menu", "night"); change("quantity", "3"); el("issue").click();
      expect(hasTotals(5, 127), "又卖出 3 张 31 元的票。再点小结时，请重新读取整个票夹。");
      expect(hasTotals(5, 127), "重复查看小结，票数和票款应保持一致。");
      mount();
      expect(hasTotals(5, 127), "重新开门后，小结也应包括从存储恢复的票。");
      break;
    }
  }
}
