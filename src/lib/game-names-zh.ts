/**
 * The Chinese names games are known by, one GAME at a time.
 *
 * A supplier line names the game in Chinese («塞尔达传说 王国之泪»), the order
 * names it in English. This is the public dictionary between the two — titles
 * printed on boxes and eShop pages, nothing from the shop's own records.
 *
 * ## Games, not franchises
 *
 * The first version of this table was a list of franchises: every Mario word in
 * one row, so an order holding Super Mario Odyssey accepted the account for
 * Super Mario Bros. Wonder at 0.9 confidence. A series word («马里奥») now only
 * ever says which shelf to look on; it never says which game.
 *
 * Each group is `[series words, games]`, and each game is `id: "alias|alias"`.
 * An alias written `=运动` counts only when it is the whole hint, for words too
 * ordinary to look for inside a longer one.
 *
 * Numbered games of a series usually need no row: «皮克敏4» and «Pikmin 4» agree
 * on the series and the number (see `account-match.ts`).
 */

type Games = Record<string, string>;
export const GAME_NAME_GROUPS: Record<string, [string, Games]> = {
  zelda: [
    "zelda|legend of zelda|hyrule|塞尔达|塞尔达传说|海拉鲁",
    {
      botw: "breath of the wild|botw|旷野之息|荒野之息",
      totk: "tears of the kingdom|totk|王国之泪",
      eow: "echoes of wisdom|智慧的再现",
      links_awakening: "links awakening|织梦岛|梦见岛",
      skyward_sword: "skyward sword|御天之剑|天空之剑",
      age_of_calamity: "age of calamity|灾厄启示录",
      age_of_imprisonment: "age of imprisonment|封印战记",
      hyrule_warriors_de: "hyrule warriors definitive|海拉鲁全明星|塞尔达无双海拉鲁全明星",
      cadence: "cadence of hyrule|海拉鲁的节奏",
    },
  ],
  mario: [
    "mario|super mario|马里奥|超级马里奥",
    {
      mario_odyssey: "super mario odyssey|mario odyssey|奥德赛|马里奥奥德赛",
      mario_wonder: "super mario bros wonder|mario bros wonder|mario wonder|惊奇|马里奥惊奇",
      mario_3d_world: "3d world|3d世界|狂怒世界|bowsers fury",
      mario_3d_all_stars: "3d all stars|3d收藏辑|3d全明星|3d合集",
      nsmb_u: "new super mario bros u|new super mario bros|新超级马里奥兄弟|新马里奥兄弟",
      mario_maker_2: "mario maker 2|mario maker|马里奥创作家|马里奥制造|马造",
      mario_rpg: "super mario rpg|mario rpg|马里奥rpg|超级马里奥rpg",
      mario_kart_8: "mario kart 8|马里奥赛车8|马车8|赛车8",
      mario_kart_world: "mario kart world|马里奥赛车世界|马车世界",
      mario_party_super: "super mario party|超级马里奥派对",
      mario_party_superstars:
        "mario party superstars|马里奥派对超级巨星|马里奥派对巨星|马里奥派对超级明星",
      mario_party_jamboree:
        "super mario party jamboree|jamboree|超级马里奥派对空前盛会|空前盛会|马里奥派对空前盛会",
      paper_mario_ttyd: "thousand year door|千年之门",
      paper_mario_origami: "origami king|折纸国王",
      mario_vs_dk: "mario vs donkey kong|马里奥对大金刚|马里奥vs大金刚",
      mario_luigi_brothership: "brothership|兄弟齐航",
      mario_golf: "super rush|mario golf|马里奥高尔夫|高尔夫超级冲冲冲",
      mario_tennis_aces: "tennis aces|网球王牌|马里奥网球王牌",
      mario_tennis_fever: "tennis fever|网球狂热|马里奥网球狂热",
      mario_strikers: "battle league|mario strikers|激战前锋|马里奥足球",
      mario_rabbids_kingdom: "kingdom battle|王国之战",
      mario_rabbids_sparks: "sparks of hope|星耀之愿|希望之星火",
      luigis_mansion_2: "luigis mansion 2|路易吉洋馆2|路易吉鬼屋2",
      luigis_mansion_3: "luigis mansion 3|路易吉洋馆3|路易吉鬼屋3",
      peach_showtime: "princess peach showtime|peach showtime|碧姬公主|桃花公主|公主表演时刻",
      captain_toad: "captain toad|奇诺比奥队长|蘑菇队长",
      mario_olympics: "olympic games|奥运会",
    },
  ],
  mario_kart: ["mario kart|马里奥赛车", {}],
  mario_party: ["mario party|马里奥派对", {}],
  mario_galaxy: ["super mario galaxy|mario galaxy|马里奥银河|超级马里奥银河", {}],
  luigi: ["luigis mansion|路易吉洋馆|路易吉鬼屋", {}],
  donkey_kong: [
    "donkey kong|大金刚",
    {
      dk_bananza: "bananza|蕉力全开",
      dk_tropical: "tropical freeze|热带寒流|热带冰冻",
      dk_returns: "donkey kong country returns|大金刚归来",
    },
  ],
  yoshi: ["yoshi|耀西", { yoshi_crafted: "crafted world|手工世界" }],
  wario: [
    "wario|warioware|瓦里奥",
    { wario_get: "get it together|分享同乐", wario_move: "move it|超级舞动" },
  ],
  smash: ["", { smash_ultimate: "super smash bros|smash bros|大乱斗|明星大乱斗" }],
  animal_crossing: [
    "",
    { acnh: "animal crossing|new horizons|动森|动物森友会|动物之森|集合啦动物森友会" },
  ],
  tomodachi: ["", { tomodachi_life: "tomodachi life|tomodachi|朋友收集|朋友收藏集|梦想生活" }],
  sports: [
    "",
    {
      switch_sports:
        "switch sports|nintendo switch sports|switch运动|运动switch|ns运动|体感运动|=运动|=体感|任天堂运动",
      ring_fit: "ring fit|健身环",
      fitness_boxing: "=fitness boxing|=有氧拳击|=健身拳击",
      clubhouse_51: "clubhouse games|51 worldwide classics|世界游戏大全51|游戏大全51",
      one_two_switch: "1 2 switch|12switch",
    },
  ],
  splatoon: ["splatoon|喷射战士|斯普拉遁|喷射|喷喷", { splatoon_raiders: "splatoon raiders" }],
  kirby: [
    "kirby|卡比|星之卡比",
    {
      kirby_forgotten: "forgotten land|探索发现",
      kirby_allies: "star allies|新星同盟",
      kirby_dream_land: "return to dream land|重返梦幻岛",
      kirby_buffet: "dream buffet|美食节",
      kirby_riders: "air riders|驭天飞行者",
    },
  ],
  metroid: [
    "metroid|银河战士|密特罗德",
    {
      metroid_dread: "metroid dread|生存恐惧",
      metroid_prime: "metroid prime remastered|metroid prime|银河战士究极|密特罗德究极",
      metroid_prime_4: "metroid prime 4|银河战士究极4|密特罗德究极4|究极4",
    },
  ],
  pikmin: ["pikmin|皮克敏", {}],
  fire_emblem: [
    "fire emblem|火焰纹章",
    {
      fe_three_houses: "three houses|风花雪月",
      fe_three_hopes: "three hopes|火焰纹章无双风花雪月|无双风花雪月",
      fe_warriors: "fire emblem warriors|火焰纹章无双",
      fe_engage: "engage|火焰纹章结合",
      fe_fortunes_weave: "fortunes weave|万紫千红",
    },
  ],
  xenoblade: [
    "xenoblade|xenoblade chronicles|异度神剑|异度之刃",
    {
      xenoblade_de: "xenoblade chronicles definitive|异度神剑决定版|异度之刃决定版|异度神剑终极版",
      xenoblade_x: "xenoblade chronicles x|异度神剑x|异度之刃x",
    },
  ],
  bayonetta: [
    "bayonetta|猎天使魔女|蓓优妮塔",
    { bayonetta_origins: "bayonetta origins|cereza|瑟蕾莎|迷途小恶魔" },
  ],
  nintendo_other: [
    "",
    {
      astral_chain: "astral chain|异界锁链",
      miitopia: "miitopia|米托邦",
      advance_wars: "advance wars|高级战争",
      another_code: "another code|双重记忆",
      endless_ocean: "endless ocean|永恒海洋",
      big_brain: "big brain academy|脑科学教室",
      arms: "=arms",
      tetris_99: "tetris 99|俄罗斯方块99",
      tetris_effect: "tetris effect|俄罗斯方块效应",
      puyo_tetris: "puyo puyo tetris|噗哟噗哟俄罗斯方块|魔法气泡俄罗斯方块",
      duskbloods: "duskbloods|黄昏之血",
      drag_x_drive: "drag x drive",
      rhythm_heaven: "rhythm heaven|rhythm paradise|节奏天国",
      nso: "switch online|=会员|switch会员|ns会员|任天堂会员",
    },
  ],
  pokemon: [
    "pokemon|宝可梦",
    {
      pokemon_scarlet: "pokemon scarlet|宝可梦朱|=朱",
      pokemon_violet: "pokemon violet|宝可梦紫|=紫",
      pokemon_sword: "pokemon sword|宝可梦剑|=剑",
      pokemon_shield: "pokemon shield|宝可梦盾|=盾",
      pokemon_diamond: "brilliant diamond|晶灿钻石",
      pokemon_pearl: "shining pearl|明亮珍珠",
      pokemon_arceus: "arceus|阿尔宙斯",
      pokemon_za: "legends z a|legends za|宝可梦传说za|传说za|=za",
      pokemon_pikachu: "lets go pikachu|去吧皮卡丘|走吧皮卡丘",
      pokemon_eevee: "lets go eevee|去吧伊布|走吧伊布",
      pokemon_dungeon: "mystery dungeon|不可思议的迷宫|救助队",
      pokemon_snap: "pokemon snap|随乐拍",
      pokemon_pokken: "pokken|宝可拳",
      pokemon_detective: "detective pikachu|名侦探皮卡丘",
      pokemon_pokopia: "pokopia",
      pokemon_champions: "pokemon champions",
    },
  ],
  /* «朱紫» and «剑盾» name a pair of separate games; which one is for a person to say. */
  pokemon_sv: ["scarlet|violet|朱紫|宝可梦朱紫", {}],
  pokemon_swsh: ["pokemon sword|pokemon shield|剑盾|宝可梦剑盾", {}],
  pokemon_bdsp: ["brilliant diamond|shining pearl|珍钻|钻石珍珠|珍珠钻石", {}],
  monster_hunter: [
    "monster hunter|怪物猎人",
    {
      mh_rise: "monster hunter rise|怪物猎人崛起|=崛起",
      mh_sunbreak: "sunbreak|曙光",
      mh_stories: "=monster hunter stories|=怪物猎人物语",
      mh_stories_2: "monster hunter stories 2|怪物猎人物语2|物语2",
      mh_stories_3: "monster hunter stories 3|怪物猎人物语3|物语3",
      mh_generations: "generations ultimate|怪物猎人gu|怪物猎人xx|mhgu|mhxx",
    },
  ],
  resident_evil: [
    "resident evil|biohazard|生化危机",
    {
      re_7: "resident evil 7|生化危机7",
      re_village: "resident evil village|生化危机8|生化危机村庄",
      re_requiem: "resident evil requiem|requiem|生化危机9|安魂曲",
      re_revelations_2: "revelations 2|生化危机启示录2",
      re_revelations: "revelations|生化危机启示录",
    },
  ],
  final_fantasy: [
    "final fantasy|ff|最终幻想",
    {
      ff7_remake:
        "final fantasy 7 remake|ff7 remake|ff7r|最终幻想7重制版|最终幻想7重制|最终幻想7重置版",
      ff7_rebirth: "final fantasy 7 rebirth|ff7 rebirth|最终幻想7重生",
      ff7_crisis_core: "crisis core|核心危机",
      ff10: "final fantasy 10|ff10|最终幻想10|最终幻想10 10 2",
      ff12: "zodiac age|final fantasy 12|最终幻想12|黄道时代",
      ff_tactics: "final fantasy tactics|ivalice chronicles|最终幻想战略版|伊瓦利斯编年史",
      ff_crystal: "crystal chronicles|水晶编年史",
      ff_theatrhythm: "theatrhythm|节奏剧场",
      ff_pixel: "pixel remaster|像素复刻版|像素重制版",
    },
  ],
  dragon_quest: [
    "dragon quest|dq|勇者斗恶龙",
    {
      dq_builders_2: "dragon quest builders 2|创世小玩家2",
      dq_builders: "dragon quest builders|创世小玩家",
      dq_treasures: "dragon quest treasures|勇者斗恶龙宝藏|蓝色眼眸与天空罗盘",
      dq_monsters: "dark prince|怪物仙境3|魔族王子",
      dq_heroes: "dragon quest heroes|勇者斗恶龙英雄集结",
    },
  ],
  persona: [
    "persona|女神异闻录",
    {
      p5r: "persona 5 royal|p5r|女神异闻录5皇家版",
      p5s: "persona 5 strikers|p5s|女神异闻录5对决|女神异闻录5s",
      p5t: "persona 5 tactica|p5t|女神异闻录5战略版|女神异闻录5t",
      p4g: "persona 4 golden|p4g|女神异闻录4黄金版",
      p3p: "persona 3 portable|p3p|女神异闻录3携带版",
      p3r: "persona 3 reload|p3r|女神异闻录3重制版|女神异闻录3reload",
    },
  ],
  smt: ["shin megami tensei|smt|真女神转生", {}],
  ea_fc: ["ea sports fc|ea fc|fc|fifa", {}],
  nba: ["nba 2k|nba|篮球", {}],
  wwe: ["wwe 2k|wwe", {}],
  just_dance: ["just dance|舞力全开", {}],
  sonic: [
    "sonic|索尼克",
    {
      sonic_frontiers: "sonic frontiers|未知边境",
      sonic_superstars: "sonic superstars|索尼克超级巨星|索尼克超级明星",
      sonic_shadow: "shadow generations|索尼克世代|暗影世代",
      sonic_origins: "sonic origins|索尼克起源",
      sonic_mania: "sonic mania|索尼克狂欢",
      sonic_forces: "sonic forces|索尼克力量",
      sonic_crossworlds: "crossworlds|索尼克赛车跨越世界|跨越世界",
      sonic_team_racing: "team sonic racing|团队索尼克赛车",
    },
  ],
  star_wars: [
    "star wars|星球大战",
    {
      sw_outlaws: "star wars outlaws|outlaws|亡命之徒|星球大战法外狂徒|法外狂徒",
      sw_skywalker: "skywalker saga|天行者传奇|天行者大传",
      sw_kotor: "knights of the old republic|旧共和国武士",
      sw_squad: "republic commando|共和国突击队",
      sw_jedi: "star wars jedi|绝地",
    },
  ],
  lego: [
    "lego|乐高",
    {
      lego_city: "lego city undercover|卧底风云|乐高都市",
      lego_horizon: "lego horizon|乐高地平线",
      lego_party: "lego party|乐高派对",
      lego_2k: "lego 2k drive|乐高2k竞速",
    },
  ],
  assassins_creed: [
    "assassins creed|刺客信条",
    {
      ac_shadows: "assassins creed shadows|刺客信条影",
      ac_odyssey: "assassins creed odyssey|刺客信条奥德赛",
      ac_rebel: "rebel collection|叛变合辑|叛变合集",
      ac_ezio: "ezio collection|艾吉奥",
    },
  ],
  dragon_ball: [
    "dragon ball|龙珠",
    {
      db_fighterz: "fighterz|龙珠斗士z|龙珠斗士",
      db_xenoverse: "xenoverse|龙珠超宇宙",
      db_kakarot: "kakarot|卡卡罗特",
      db_sparking: "sparking zero|sparking|电光炸裂",
      db_heroes: "world mission|龙珠英雄",
    },
  ],
  naruto: [
    "naruto|火影忍者|火影",
    {
      naruto_connections: "storm connections|究极风暴羁绊|终极风暴羁绊|终极风暴连接",
      naruto_trilogy: "storm trilogy|究极风暴三部曲|终极风暴三部曲",
      naruto_shinobi: "shinobi striker|新忍出击",
    },
  ],
  one_piece: [
    "one piece|海贼王",
    {
      op_odyssey: "one piece odyssey|海贼王时光旅诗|时光旅诗",
      op_unlimited: "unlimited world red|无尽世界|无限世界",
    },
  ],
  op_warriors: ["pirate warriors|海贼无双", {}],
  demon_slayer: [
    "demon slayer|鬼灭之刃|kimetsu no yaiba",
    {
      ds_hinokami_2: "hinokami chronicles 2|火之神血风谭2",
      ds_hinokami: "hinokami chronicles|火之神血风谭",
      ds_board: "sweep the board|目指最强队士|鬼灭之刃桌游",
    },
  ],
  anime_other: [
    "",
    {
      jujutsu: "jujutsu kaisen|咒术回战",
      tsubasa: "captain tsubasa|足球小将",
      bleach: "bleach|死神魂之觉醒",
    },
  ],
  my_hero: ["my hero|我的英雄学院", {}],
  attack_titan: ["attack on titan|进击的巨人", {}],
  minecraft: [
    "",
    {
      minecraft: "minecraft|我的世界",
      minecraft_dungeons: "minecraft dungeons|我的世界地下城",
      minecraft_legends: "minecraft legends|我的世界传奇",
      minecraft_story: "minecraft story mode|我的世界故事模式",
    },
  ],
  overcooked: [
    "overcooked|胡闹厨房",
    { overcooked_all: "overcooked all you can eat|胡闹厨房全都好吃|全都好吃|吃到饱" },
  ],
  hollow_knight: [
    "",
    { hollow_knight: "hollow knight|空洞骑士", silksong: "hollow knight silksong|silksong|空洞骑士丝之歌|丝之歌" },
  ],
  hades: ["hades|哈迪斯", {}],
  ori: [
    "=ori|奥日",
    { ori_blind: "blind forest|黑暗森林", ori_wisps: "will of the wisps|萤火意志" },
  ],
  octopath: ["octopath traveler|octopath|八方旅人", {}],
  story_of_seasons: [
    "story of seasons|牧场物语",
    {
      sos_mineral: "friends of mineral town|重聚矿石镇",
      sos_olive: "pioneers of olive town|橄榄镇",
      sos_wonderful: "a wonderful life|美好人生|精彩生活",
      sos_bazaar: "grand bazaar|风之繁华集市|繁华集市",
    },
  ],
  rune_factory: [
    "rune factory|符文工厂",
    { rf_azuma: "guardians of azuma|龙之国" },
  ],
  my_time: ["my time at", { portia: "portia|波西亚时光", sandrock: "sandrock|沙石镇时光" }],
  crash: [
    "crash|crash bandicoot|古惑狼",
    {
      crash_trilogy: "n sane trilogy|古惑狼三部曲|疯狂三部曲",
      crash_4: "crash bandicoot 4|its about time|古惑狼4|时机已到",
      crash_racing: "crash team racing|nitro fueled|古惑狼赛车",
    },
  ],
  gta: [
    "gta|grand theft auto|侠盗猎车手",
    { gta_trilogy: "gta the trilogy|grand theft auto the trilogy|侠盗猎车手三部曲|gta三部曲" },
  ],
  red_dead: ["red dead redemption|red dead|rdr|荒野大镖客|大镖客", {}],
  dark_souls: ["dark souls|黑暗之魂|黑魂", {}],
  diablo: ["diablo|暗黑破坏神", { diablo_2: "diablo 2 resurrected|暗黑破坏神2|狱火重生" }],
  borderlands: ["borderlands|无主之地", {}],
  bioshock: ["bioshock|生化奇兵", {}],
  doom: ["doom|毁灭战士", { doom_eternal: "doom eternal|毁灭战士永恒" }],
  mortal_kombat: ["mortal kombat|真人快打", {}],
  street_fighter: ["street fighter|街头霸王|街霸", {}],
  civilization: ["civilization|civ|文明", {}],
  ace_attorney: ["ace attorney|逆转裁判|大逆转裁判", {}],
  trails: ["legend of heroes|trails|轨迹", {}],
  atelier: ["atelier|炼金工房", {}],
  little_nightmares: ["little nightmares|小小梦魇", {}],
  tony_hawk: ["tony hawk|托尼霍克", {}],
  taiko: ["taiko|太鼓达人", {}],
  yakuza: ["yakuza|如龙", {}],
  hitman: ["hitman|杀手", { hitman_woa: "world of assassination|暗杀世界" }],
  kingdom_hearts: ["kingdom hearts|王国之心", {}],
  mega_man: ["mega man|megaman|洛克人", {}],
  castlevania: ["castlevania|恶魔城", {}],
  metal_gear: ["metal gear|合金装备", {}],
  tomb_raider: ["tomb raider|古墓丽影", {}],
  call_of_duty: ["call of duty|使命召唤", {}],
  plants_zombies: ["plants vs zombies|植物大战僵尸", {}],
  digimon: ["digimon|数码宝贝|数码暴龙", {}],
  dragons_dogma: ["dragons dogma|龙之信条", {}],
  sniper_elite: ["sniper elite|狙击精英", {}],
  wolfenstein: ["wolfenstein|德军总部", {}],
  metro: ["=metro|metro exodus|metro 2033|地铁离去|地铁归来", {}],
  paw_patrol: ["paw patrol|汪汪队", {}],
  hello_kitty: ["hello kitty|凯蒂猫", {}],
  disney: ["disney|迪士尼", {}],
  moving_out: ["moving out|胡闹搬家", {}],
  tales_of: [
    "tales of",
    {
      tales_vesperia: "vesperia|宵星传说",
      tales_symphonia: "symphonia|仙乐传说",
      tales_graces: "graces f|圣恩传说",
      tales_xillia: "xillia|无尽传说",
    },
  ],
  coop: [
    "",
    {
      it_takes_two: "it takes two|双人成行",
      split_fiction: "split fiction|双影奇境",
      unravel_two: "unravel two|毛线小精灵2|毛线小精灵",
      human_fall_flat: "human fall flat|人类一败涂地",
      gang_beasts: "gang beasts|萌萌小人大乱斗",
      among_us: "among us",
      fall_guys: "fall guys|糖豆人",
      snipperclips: "snipperclips|剪纸",
    },
  ],
  indie: [
    "",
    {
      stardew: "stardew valley|stardew|星露谷物语|星露谷",
      terraria: "terraria|泰拉瑞亚",
      dont_starve: "dont starve|饥荒",
      dead_cells: "dead cells|死亡细胞|重生细胞",
      celeste: "celeste|蔚蓝",
      cuphead: "cuphead|茶杯头",
      undertale: "undertale|传说之下",
      deltarune: "deltarune|三角符文",
      slay_the_spire: "slay the spire|杀戮尖塔",
      balatro: "balatro|小丑牌",
      dave_diver: "dave the diver|潜水员戴夫",
      powerwash: "powerwash|冲就完事",
      dredge: "dredge|渔帆暗涌",
      vampire_survivors: "vampire survivors|吸血鬼幸存者",
      cult_of_lamb: "cult of the lamb|咩咩启示录",
      spiritfarer: "spiritfarer|灵魂摆渡人",
      limbo: "=limbo|地狱边境",
      inscryption: "inscryption|邪恶冥刻",
      disco_elysium: "disco elysium|极乐迪斯科",
      no_mans_sky: "no mans sky|无人深空",
      subnautica: "subnautica|深海迷航",
      subnautica_zero: "subnautica below zero|深海迷航零度之下|零度之下",
      outer_wilds: "outer wilds|星际拓荒",
      goat_simulator: "goat simulator|模拟山羊",
      sea_of_stars: "sea of stars|星之海",
      eiyuden: "eiyuden chronicle|百英雄传",
      blasphemous: "blasphemous|神之亵渎",
    },
  ],
  big_third_party: [
    "",
    {
      hogwarts: "hogwarts legacy|霍格沃茨之遗|霍格沃茨|霍格华兹",
      quidditch: "quidditch champions|魁地奇",
      cyberpunk: "cyberpunk 2077|cyberpunk|赛博朋克2077|赛博朋克|=2077",
      witcher_3: "witcher 3|巫师3",
      skyrim: "skyrim|上古卷轴5|上古卷轴|天际省",
      elden_ring: "elden ring|艾尔登法环|老头环",
      nier_automata: "nier automata|尼尔自动人形|尼尔机械纪元",
      nioh: "=nioh|=仁王",
      unicorn_overlord: "unicorn overlord|圣兽之王",
      triangle_strategy: "triangle strategy|三角战略",
      live_a_live: "live a live|时空勇士",
      bravely_2: "bravely default 2|勇气默示录2",
      bravely_hd: "bravely default flying fairy|勇气默示录hd",
      ni_no_kuni: "ni no kuni|二之国",
      dying_light: "dying light|消逝的光芒",
      alien_isolation: "alien isolation|异形隔离",
      batman_arkham: "batman arkham|蝙蝠侠阿卡姆",
      fenyx: "immortals fenyx|渡神纪",
      prince_persia: "lost crown|失落的王冠",
      rayman_legends: "rayman legends|雷曼传奇",
      fantasy_life: "fantasy life|幻想生活",
      dreamlight: "dreamlight valley|梦幻星谷|星梦谷",
      epic_mickey: "epic mickey|史诗米奇",
      two_point_hospital: "two point hospital|双点医院",
      two_point_campus: "two point campus|双点校园",
      cities_skylines: "cities skylines|都市天际线",
      jurassic_evolution: "jurassic world evolution|侏罗纪世界进化",
      nfs_hot_pursuit: "need for speed|极品飞车",
      rocket_league: "rocket league|火箭联盟",
      overwatch: "overwatch|守望先锋",
      fortnite: "fortnite|堡垒之夜",
      fallout_4: "fallout 4|辐射4",
      indiana_jones: "indiana jones|夺宝奇兵",
      ninja_gaiden: "=ninja gaiden|=忍者龙剑传",
      okami: "okami|大神绝景版",
      miku: "hatsune miku|初音未来",
      monopoly: "monopoly|大富翁",
      /* Not sold for a Nintendo console, and named so that a stray line is recognised as something else. */
      black_myth: "black myth|wukong|黑神话",
      god_of_war: "god of war|战神",
      astro_bot: "astro bot|宇宙机器人",
      bloodborne: "bloodborne|血源诅咒|血源",
      sekiro: "sekiro|只狼",
      spider_man: "spider man|spiderman|蜘蛛侠",
      last_of_us: "last of us|最后生还者|美国末日",
      silent_hill_2: "silent hill 2|寂静岭2",
    },
  ],
};

/** The same thing written differently, folded to one spelling before anything is compared. */
export const NAME_SYNONYMS: [RegExp, string][] = [
  [/马力欧|马力奥|马利奥|玛利欧|玛丽欧|玛丽奥|玛利奥|马里欧|超级玛丽/g, "马里奥"],
  [/瓦力欧|瓦利欧|瓦里欧/g, "瓦里奥"],
  [/精灵宝可梦|口袋妖怪|神奇宝贝|宠物小精灵|宝梦/g, "宝可梦"],
  [/萨尔达|赛尔达/g, "塞尔达"],
  [/怪猎|魔物猎人/g, "怪物猎人"],
  [/火焰之纹章|圣火降魔录|火纹/g, "火焰纹章"],
  [/咚奇刚|森喜刚/g, "大金刚"],
  [/恶灵古堡/g, "生化危机"],
  [/太空战士/g, "最终幻想"],
  [/七龙珠/g, "龙珠"],
  [/航海王/g, "海贼王"],
  [/歧路旅人/g, "八方旅人"],
  [/黑帝斯/g, "哈迪斯"],
  [/快打旋风/g, "街头霸王"],
  [/分手厨房|煮糊了|煮过头/g, "胡闹厨房"],
  [/符文工房/g, "符文工厂"],
  [/太鼓之达人|太鼓の达人/g, "太鼓达人"],
  [/音速小子|刺猬索尼克/g, "索尼克"],
  [/路易基|路易奇/g, "路易吉"],
  [/马车(?=\s?\d)/g, "马里奥赛车"],
  [/super mario galaxy (?:and )?super mario galaxy 2/g, "super mario galaxy 1 2"],
];

/**
 * Traditional → Simplified, for the characters game titles actually use.
 *
 * Hong Kong and Taiwan titles arrive in Traditional. Not a converter: a
 * character missing here only makes a name look a little less alike, and the
 * worst that does is ask the admin.
 */
const TRADITIONAL =
  "萬與專業東絲丟兩嚴喪個豐臨為麗舉義烏樂喬習鄉書買亂爭虧雲亞產畝親億僅從侖倉儀們價眾優會傘偉傳傷倫偽體餘傭俠侶債傾僑兒黨蘭關興養獸內岡冊寫軍農馮沖決況凍淨涼減湊幾鳳憑凱擊鑿劃劉則剛創刪別劍劇勸辦務動勵勁勞勢區醫華協單賣盧衛卻廠廳歷厲壓厭縣參雙發變敘葉號嘆嚇嗎啟吳員響問喚嘍嚕園圍國圖圓聖場壞塊堅壇墳墜壘牆壯聲殼壺處備復夠頭誇奪奮獎奧婦媽嫵嬌孫學寶實寵審憲宮寬賓對尋導將爾塵嘗屍盡層屆屬歲島嶺峽崗巔幣帥師帳帶幫廣慶廬庫應廟廢開異棄張彌彎彈強歸當錄徹徑憶懷態總戀懇惡惱懸驚懼慘懲慣戲戰戶撲執擴掃揚擾撫拋搶護報擔擬擁攔擇掛擋揮損換據擄搖攜攝數敵斬斷無舊時曠晝顯晉曬曉暈暫術機殺雜權條來楊傑極構槍楓樞夢檢樓標棧樹橋機歡歐殘殲毀畢氣漢湯溝滅淚澤潔灑濃濤漸漁溫遊灣濕滾滿濾濫灘潛瀾瀟災爐炸點煉爛煙燒熱煥愛爺犧狀獨獄獵獻環現瑪瓊瘋癒盜監盤睜矚矯礦碼礎確禮禍離禿種稱穩窮竄競筆簡簾籃糧緊纏紀約級紅紋純紗紙紛線練組細織終紹經結繞繪給絡絕統繼績維綿綜綠緣編緩縮網羅罰罷職聯聰肅腸膚腎腫脅勝腦腳膠臉艦艙艱藝節蘇莊蘋範薦藥獲營蕭薩藍虛蟲蝕螞蠻補襲裝見觀規視覺覽觸計訂認討讓訓議記講許論設訪證評識詐詞試詩誠話誕詭詢該詳語誤說請諸諾讀調談謀謊謎謝謠證譯護財責賢敗貨質販貪貧購貫貴賀賊資賽贊賞賜賴贏趕趙跡踐蹤躍軌軒轉輪軟轟輕載較輛輝輯輸轄邊遼達遷過邁運還這進遠違連遲適選遺鄧鄭鄰醬釋鑒針鈦鋼鐘鈴鉛鐵銀銅銘鋒鋼錯鍋鍛鎖鎮鏡長門閃閉問闖間聞閣闊隊陽陰陣階際陸險隨隱難雞霧靈靜韓頁頂項順須頑頓預領頗頻題顏額顛風飄飛飢飯飲餓館馬馳騎騙驅驗騰驟魚魯鮮鳥鳴鴨鵝鷹黃齊齒龍龜";
const SIMPLIFIED =
  "万与专业东丝丢两严丧个丰临为丽举义乌乐乔习乡书买乱争亏云亚产亩亲亿仅从仑仓仪们价众优会伞伟传伤伦伪体余佣侠侣债倾侨儿党兰关兴养兽内冈册写军农冯冲决况冻净凉减凑几凤凭凯击凿划刘则刚创删别剑剧劝办务动励劲劳势区医华协单卖卢卫却厂厅历厉压厌县参双发变叙叶号叹吓吗启吴员响问唤喽噜园围国图圆圣场坏块坚坛坟坠垒墙壮声壳壶处备复够头夸夺奋奖奥妇妈妩娇孙学宝实宠审宪宫宽宾对寻导将尔尘尝尸尽层届属岁岛岭峡岗巅币帅师帐带帮广庆庐库应庙废开异弃张弥弯弹强归当录彻径忆怀态总恋恳恶恼悬惊惧惨惩惯戏战户扑执扩扫扬扰抚抛抢护报担拟拥拦择挂挡挥损换据掳摇携摄数敌斩断无旧时旷昼显晋晒晓晕暂术机杀杂权条来杨杰极构枪枫枢梦检楼标栈树桥机欢欧残歼毁毕气汉汤沟灭泪泽洁洒浓涛渐渔温游湾湿滚满滤滥滩潜澜潇灾炉炸点炼烂烟烧热焕爱爷牺状独狱猎献环现玛琼疯愈盗监盘睁瞩矫矿码础确礼祸离秃种称稳穷窜竞笔简帘篮粮紧缠纪约级红纹纯纱纸纷线练组细织终绍经结绕绘给络绝统继绩维绵综绿缘编缓缩网罗罚罢职联聪肃肠肤肾肿胁胜脑脚胶脸舰舱艰艺节苏庄苹范荐药获营萧萨蓝虚虫蚀蚂蛮补袭装见观规视觉览触计订认讨让训议记讲许论设访证评识诈词试诗诚话诞诡询该详语误说请诸诺读调谈谋谎谜谢谣证译护财责贤败货质贩贪贫购贯贵贺贼资赛赞赏赐赖赢赶赵迹践踪跃轨轩转轮软轰轻载较辆辉辑输辖边辽达迁过迈运还这进远违连迟适选遗邓郑邻酱释鉴针钛钢钟铃铅铁银铜铭锋钢错锅锻锁镇镜长门闪闭问闯间闻阁阔队阳阴阵阶际陆险随隐难鸡雾灵静韩页顶项顺须顽顿预领颇频题颜额颠风飘飞饥饭饮饿馆马驰骑骗驱验腾骤鱼鲁鲜鸟鸣鸭鹅鹰黄齐齿龙龟";

export const TRADITIONAL_TO_SIMPLIFIED: ReadonlyMap<string, string> = new Map(
  [...TRADITIONAL].map((char, index) => [char, [...SIMPLIFIED][index] ?? char]),
);
