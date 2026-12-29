import { describe, expect, it } from "vitest";
import { buildDeck, commanderCandidates, deckProfileFor, deckStats } from "./deckBuilder";
import type { CardRecord } from "./types";

const c=(id:string,name:string,typeLine:string,oracleText:string,count=4):CardRecord=>({
  id,name,set:"tst",collectorNumber:"1",lang:"en",foil:false,count,addedAt:1,updatedAt:1,manaValue:/^\d/.test(name)?Number(name[0]):2,
  colors:[],colorIdentity:[],typeLine,oracleText,legalities:{commander:"legal",standard:"legal"},isBasicLand:/Basic Land/.test(typeLine)
});
describe("deck builder",()=>{
  it("erkennt Commander",()=>{
    const x=c("1","A","Legendary Creature — Human","partner");
    expect(commanderCandidates([x],[])).toHaveLength(1);
  });
  it("respektiert Sammlung und Commander-Größe",()=>{
    const cards=[
      c("cmd","Commander","Legendary Creature — Human",""),
      ...Array.from({length:40},(_,i)=>c(String(i),"Island","Basic Land — Island","",10))
    ];
    const d=buildDeck(cards,{name:"x",format:"commander" as const,colors:[],commander:cards[0],targetManaValue:3});
    expect(d.commanderIds).toEqual(["cmd"]);
    // total = Hauptdeck + Commander; das Hauptdeck selbst darf höchstens 99 Karten enthalten.
    expect(d.cards.some(card=>card.id==="cmd")).toBe(false);
    expect(d.cards.reduce((sum,card)=>sum+card.count,0)).toBeLessThanOrEqual(99);
    expect(deckStats(d).total).toBeLessThanOrEqual(100);
  });
  it("gewichtet verifizierte Turniersignale ohne Deckregeln zu umgehen",()=>{
    const land=c("land","Wastes","Basic Land — Wastes","",30);
    const creatures=Array.from({length:28},(_,i)=>
      c(
        `signal-${i}`,
        i===0?"A Weak Card":i===27?"Z Strong Card":`M Card ${String(i).padStart(2,"0")}`,
        "Creature — Test",
        "Vigilance",
        4
      )
    );
    const pool=[land,...creatures];
    const options={name:"x",format:"standard" as const,colors:[],targetManaValue:2};
    const baseline=buildDeck(pool,options);
    const informed=buildDeck(pool,{
      ...options,
      intelligence:{
        cards:{
          "z strong card":{performance:1},
          "a weak card":{performance:-1}
        },
        topDeckAvailable:true
      }
    });
    const copies=(deck:ReturnType<typeof buildDeck>,name:string)=>
      deck.cards.find(card=>card.name===name)?.count??0;
    expect(copies(informed,"Z Strong Card")).toBeGreaterThan(copies(baseline,"Z Strong Card"));
    expect(copies(informed,"A Weak Card")).toBeLessThan(copies(baseline,"A Weak Card"));
    expect(deckStats(informed).total).toBe(60);
  });
  it("übernimmt Community-Struktur nur konservativ",()=>{
    const commander=c("cmd","Commander","Legendary Creature — Human","",1);
    const land=c("land","Wastes","Basic Land — Wastes","",100);
    const creatures=Array.from({length:80},(_,i)=>
      c(`community-${i}`,`M Community ${String(i).padStart(2,"0")}`,"Creature — Test","Vigilance",1)
    );
    const deck=buildDeck([commander,land,...creatures],{
      name:"x",
      format:"commander" as const,
      colors:[],
      commander,
      targetManaValue:3,
      intelligence:{
        cards:{},
        archidektAvailable:true,
        edhrecAvailable:true,
        structure:{lands:42,targetManaValue:5,sampleDecks:20}
      }
    });
    const lands=deck.cards
      .filter(card=>/Land/.test(card.typeLine??""))
      .reduce((sum,card)=>sum+card.count,0);
    expect(lands).toBe(38);
    expect(deck.targetManaValue).toBeCloseTo(3.4);
    expect(deck.cards.some(card=>card.id==="cmd")).toBe(false);
    expect(deck.cards.reduce((sum,card)=>sum+card.count,0)).toBe(99);
    expect(deckStats(deck).total).toBe(100);
  });
  it("berechnet Mana Value",()=>{
    const d={cards:[c("a","A","Creature","")].map(x=>({...x,count:2,role:"Creature",reason:"x",available:2})),sideboard:[],commanderIds:[],format:"standard" as const,id:"x",name:"x",createdAt:1,updatedAt:1,colors:[]};
    expect(deckStats(d).averageManaValue).toBe(2);
  });
  it("kombiniert zwei Strategien zu gemittelten Zielwerten; eine allein bleibt unverändert",()=>{
    const profile=(strategy:"reanimator"|"typal",secondStrategy?:"reanimator"|"typal")=>deckProfileFor("commander",3,{strategy,secondStrategy});
    const [a,b,both]=[profile("reanimator"),profile("typal"),profile("reanimator","typal")];
    expect(profile("reanimator","reanimator")).toEqual(a);
    for(const key of ["lands","ramp","draw","recursion","synergy"] as const) expect(both[key]).toBe(Math.round((a[key]+b[key])/2));
    expect([both.strategy,both.secondStrategy]).toEqual(["reanimator","typal"]);
  });
  it("baut mit zwei Strategien ein Deck, das Karten für beide enthält",()=>{
    const land=c("land","Wastes","Basic Land — Wastes","",40);
    const fill=Array.from({length:30},(_,i)=>c(`f${i}`,`M Karte ${String(i).padStart(2,"0")}`,"Creature — Test","Vigilance",4));
    const aggro=c("z1","Z Angriff","Creature — Test","Haste. Trample. This creature attacks each combat if able.",4);
    const control=c("z2","Z Konter","Instant","Counter target spell.",4);
    const deck=buildDeck([land,...fill,aggro,control],{name:"x",format:"standard" as const,colors:[],targetManaValue:2,tuning:{strategy:"aggressive",secondStrategy:"control"}});
    const names=deck.cards.map(card=>card.name);
    expect(names).toEqual(expect.arrayContaining(["Z Angriff","Z Konter"]));
    expect(deckStats(deck).total).toBe(60);
  });
});
