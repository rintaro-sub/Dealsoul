#!/usr/bin/env python3
"""Dealsoul のイラストをローカル ComfyUI (nova.py) で生成し、WebP に変換して client/public/art/ に置く。

使い方:
  python3 tools/gen_art.py            # 未生成のものだけ生成
  python3 tools/gen_art.py npc_tina    # 指定IDだけ再生成（上書き）
生成元PNGは tools/raw/ に残る（gitignore 推奨）。
"""
import glob, os, shutil, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "tools", "raw")
OUT = os.path.join(ROOT, "client", "public", "art")
NOVA = "/mnt/github/ComfyUI/nova.py"
PY = "/mnt/github/ComfyUI/.venv/bin/python"

Q = "masterpiece, best quality, score_7, safe, anime coloring, fantasy, "
NEG = ("worst quality, low quality, score_1, score_2, score_3, blurry, jpeg artifacts, bad anatomy, bad hands, "
       "extra digits, watermark, signature, text, letters, logo, nsfw, cleavage, modern clothes")
SCN = ", no humans, scenery, detailed background, cinematic lighting, wide shot, late medieval mediterranean trading city"
POR = "solo, upper body, looking at viewer, portrait, detailed background, depth of field, blurry background, "

SCENES = {
    "scene_port": "stone harbor docks, wooden sailing ships, warehouses, market stalls with striped awnings, barrels, seagulls, morning light",
    "scene_old_town": "old town craftsmen street, guild hall with banners, stone archways, workshops with hanging signs, cobblestone, afternoon light",
    "scene_hill": "hilltop district, grand white mansions, gardens, golden domed council hall, view of harbor far below, clear sky",
    "scene_downtown": "poor downtown alley, narrow lanes, laundry lines between old houses, cheap food stalls, puddles, warm lanterns",
    "scene_contract_court": "grand registry hall interior, tall columns, long wooden desks with ledgers, huge glowing magic seal on the floor, stained glass, solemn",
    "scene_harbor_lamp": "cozy harbor inn tavern interior, wooden beams, lanterns, counter with mugs, round tables, fireplace, view of ships through window",
    "scene_attic": "full frame, small warehouse attic room, slanted wooden roof, straw bed, small window with harbor view, old ledger book on crate, dusty light rays",
    "shop_tavern": "lively tavern interior, long tables, mugs of ale, barrels, warm candlelight",
    "shop_lodging": "simple inn lobby, reception counter with keys, staircase, lanterns",
    "shop_eatery": "small eatery interior, steaming pots, bread on counter, wooden tables, warm light",
    "shop_warehouse": "large harbor warehouse interior, stacked crates and sacks, ropes, pulleys, light through gaps",
    "shop_stall": "open market stall, fruits and fish on display, striped awning, crowded market street",
    "shop_workshop": "craftsman workshop interior, anvil, tools on wall, glowing forge, half-finished mechanical devices",
    "shop_guild": "merchant guild hall interior, notice board with papers, heavy desks, guild banners",
    "shop_luxury": "luxury boutique interior, velvet, gold ornaments, display cases with jewels",
    "shop_bank": "elegant bank interior, marble counter, brass scales, stacks of gold coins, ledgers",
    "shop_trading": "trading company office, maps on wall, globe, cargo manifests, window with ships",
    "shop_pawn": "cluttered pawn shop interior, shelves of secondhand goods, scales, dim light",
    "shop_employment": "job placement office, crowded waiting benches, notice board with job postings, plain room",
    "shop_retail": "small general store interior, shelves with jars and goods, counter, shop bell",
    "shop_magic": "magic stone shop interior, glowing crystals in glass cases, engraved tablets, blue light",
}

NPCS = {
    "npc_player": "1boy, young merchant apprentice, 18 years old, messy brown hair, determined eyes, simple linen shirt, worn vest, harbor background",
    "npc_mina": "1girl, tiny fairy spirit, floating, petite, light blue hair, short twintails, sparkling aqua eyes, glowing aura, simple white tunic, small light wings, smug smile, sparkles, sky background",
    "npc_tina": "1girl, young woman, inn waitress, brown hair tied back, ponytail, rolled up sleeves, apron, friendly smile, holding tray, cozy tavern background",
    "npc_volk": "1man, middle-aged, thin, cold expressionless face, slicked back black hair, dark long coat, holding ledger and quill, candlelit office background",
    "npc_jig": "1man, adult, red eyes, sly grin, flashy high collar coat, holding folded contract, dark alley background",
    "npc_noe": "1girl, adult woman, medieval registry clerk, neatly tied dark hair, ink stains on fingers, long dark scholar robe, neutral expression, holding quill and parchment, candlelit archive bookshelf background",
    "npc_glad_ironheart": "1man, mature, stout, graying hair, stern face, formal heavy coat, guild badge, guild hall background",
    "npc_leonard_ardel": "1man, young nobleman, blonde hair neatly styled, confident smirk, bright colored ornate coat, chin up, mansion background",
    "npc_mary_stone": "1woman, mature female ship captain, tanned skin, broad shoulders, tricorn hat, long sailor coat, hearty grin, ship deck background",
    "npc_garan_vest": "1man, large shipping magnate, tanned face, short cropped hair, thick coat with large clasp, bold laugh, harbor office background",
    "npc_celestia_orm": "1woman, mature banker, hair tied up neatly, straight posture, dark tailored dress, holding notebook, calm cold smile, bank background",
    "npc_bordeaux": "1man, dwarf, short, thick arms, braided beard, leather apron, tools, gruff face, forge background",
    "npc_lin_fa": "1woman, adult, short neat black hair, sharp eyes, chinese style merchant jacket, mandarin collar, holding abacus, medieval fantasy food stall background, lanterns",
    "npc_edward_hargrave": "1man, middle-aged englishman, short neat hair, slim, upright posture, high collar coat, leather document case, pocket watch, office background",
    "npc_mother_irza": "1woman, old woman, gray streaked hair, warm gentle smile, plain long robe, patched bag, orphanage background",
}

STORY = {
    "story_title": "1boy, young merchant seen from behind, pulling old wooden cart, standing on hill overlooking fantasy harbor city at sunset, tiny glowing fairy girl floating beside him, sailing ships, golden sky, epic scenery",
    "story_p1": "1man, exhausted office worker collapsed on desk at night, glowing computer monitors, scattered documents, beam of white light from above, mysterious, dark room",
    "story_p2": "1man, cold moneylender in dark coat sliding a contract across a wooden table, candlelight, glowing magic seal on parchment, gold coins, tense atmosphere, close-up of hands and table",
    "story_p3": "1boy, young merchant apprentice waking up in a dusty warehouse attic, morning light rays, tiny fairy girl with light blue twintails and aqua eyes and white tunic floating in front of him, pointing finger, surprised",
    "story_p4": "giant glowing golden magic seal stamped onto parchment contract, magic circle, sparks of light, contract hall, dramatic close-up, no humans",
}


def jobs():
    for i, p in SCENES.items():
        yield i, Q + p + SCN, 1216, 832
    for i, p in NPCS.items():
        yield i, Q + POR + p, 832, 1216
    for i, p in STORY.items():
        yield i, Q + p + ", cinematic lighting, detailed background", 1216, 832


def to_webp(src, dst, width):
    code = ("from PIL import Image;import sys;im=Image.open(sys.argv[1]).convert('RGB');w=int(sys.argv[3]);"
            "h=round(im.height*w/im.width);im.resize((w,h),Image.LANCZOS).save(sys.argv[2],'WEBP',quality=80,method=6)")
    subprocess.run([PY, "-c", code, src, dst, str(width)], check=True)


def main():
    os.makedirs(RAW, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    only = set(sys.argv[1:])
    tmp = os.path.join(RAW, "_tmp")
    for n, (i, prompt, w, h) in enumerate(jobs()):
        if only and i not in only:
            continue
        raw = os.path.join(RAW, f"{i}.png")
        if not os.path.exists(raw) or only:
            shutil.rmtree(tmp, ignore_errors=True)
            r = subprocess.run([PY, NOVA, prompt, "-n", NEG, "-W", str(w), "-H", str(h), "--seed", str(7100 + n + int(os.environ.get("SEED_OFFSET", "0"))), "-o", tmp],
                               capture_output=True, text=True)
            outs = glob.glob(os.path.join(tmp, "*.png"))
            if r.returncode or not outs:
                print("FAIL", i, r.stderr[-400:], flush=True)
                continue
            shutil.move(outs[0], raw)
        to_webp(raw, os.path.join(OUT, f"{i}.webp"), 1216 if w > h else 640)
        print("ok", i, flush=True)
    shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
