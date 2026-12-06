(() => {
  const HEROES = [
    {
      id: "thrall",
      seat: 0,
      faction: "orc",
      name: "Тралл",
      factionName: "Орки",
      mote: "rgba(120, 230, 70, 0.85)",
      tone: 146,
      idle: { src: "/heroes/thrall-still.webp?v=7", poster: "/heroes/thrall-still.webp?v=7" },
    },
    {
      id: "arthas",
      seat: 1,
      faction: "undead",
      name: "Артас",
      factionName: "Нежить",
      mote: "rgba(150, 220, 255, 0.85)",
      tone: 196,
      idle: { src: "/heroes/arthas-still.webp?v=7", poster: "/heroes/arthas-still.webp?v=7" },
    },
    {
      id: "varian",
      seat: 2,
      faction: "human",
      name: "Вариан Ринн",
      factionName: "Люди",
      mote: "rgba(240, 190, 70, 0.85)",
      tone: 262,
      idle: { src: "/heroes/varian-still.webp?v=7", poster: "/heroes/varian-still.webp?v=7" },
    },
    {
      id: "tyrande",
      seat: 3,
      faction: "elf",
      name: "Тиранда Шелест Ветра",
      factionName: "Ночные эльфы",
      mote: "rgba(210, 150, 255, 0.85)",
      tone: 330,
      idle: { src: "/heroes/tyrande-still.webp?v=7", poster: "/heroes/tyrande-still.webp?v=7" },
    },
  ];

  function bySeat(seat) {
    return HEROES.find((hero) => hero.seat === seat) || null;
  }

  const api = { list: HEROES, bySeat };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.Heroes = api;
})();
