// รูปทุกจุดของร้านมาจากแหล่งแจกฟรีที่ตรวจสิทธิ์แล้วเท่านั้น
// ไม่วาดเอง ไม่สร้างภาพเอง และไม่ใช้รูปคนจริง ตัวละครมีลิขสิทธิ์ หรือ K-pop
// ตรวจแหล่งล่าสุด 22 ธันวาคม 2026 รายละเอียดเต็มอยู่ใน docs/ASSET-REGISTRY.md
const PEXELS_LICENSE = 'Pexels License';
const PEXELS_LICENSE_URL = 'https://www.pexels.com/license/';
const CC0 = 'CC0 1.0';
const CC0_URL = 'https://creativecommons.org/publicdomain/zero/1.0/';
const PD = 'Public Domain';
const PD_URL = 'https://creativecommons.org/publicdomain/mark/1.0/';
const CHECKED = '2026-12-22';

const pexels = (key, title, creator, sourcePage, directUrl, alt, use) => Object.freeze({
  key, title, creator, sourcePage, directUrl, alt, use,
  license: PEXELS_LICENSE, licenseUrl: PEXELS_LICENSE_URL, checkedAt: CHECKED,
  note: 'ใช้เชิงพาณิชย์และครอปปรับขนาดได้ ไม่บังคับเครดิต ห้ามขายไฟล์รูปเดิมเดี่ยว ๆ ห้ามใช้เป็นเครื่องหมายการค้า'
});
const commons = (key, title, creator, sourcePage, directUrl, alt, use, license = CC0, licenseUrl = CC0_URL) => Object.freeze({
  key, title, creator, sourcePage, directUrl, alt, use,
  license, licenseUrl, checkedAt: CHECKED,
  note: license === CC0
    ? 'ใช้เชิงพาณิชย์ ดัดแปลง และแจกต่อได้ ไม่บังคับเครดิต แต่ร้านบันทึกชื่อผู้สร้างไว้ทุกใบ'
    : 'งานสาธารณสมบัติ ใช้เชิงพาณิชย์และดัดแปลงได้ ร้านบันทึกแหล่งที่มาไว้ทุกใบ'
});

export const FREE_IMAGES = Object.freeze([
  pexels('catGalaxy', 'A Cat in Front of Galaxy Background', 'Kyrylo Zahorodniy',
    'https://www.pexels.com/photo/a-cat-in-front-of-galaxy-background-16383427/',
    'https://images.pexels.com/photos/16383427/pexels-photo-16383427/free-photo-of-a-cat-in-front-of-galaxy-background.jpeg',
    'แมวอยู่หน้าฉากกาแล็กซี', 'หัวแผงหลัก หน้าแรก และปกแบรนด์'),
  pexels('nebula', 'Photo of Galaxy', 'Felix Mittermeier',
    'https://www.pexels.com/photo/photo-of-galaxy-2832071/',
    'https://images.pexels.com/photos/2832071/pexels-photo-2832071.jpeg',
    'เนบิวลาและดาวเต็มท้องฟ้า', 'แผงเนบิวลา หลังการ์ด และรูปสำรอง'),
  pexels('spiralGalaxy', 'Spiral Galaxy Illustration in Deep Space', 'Zelch Csaba',
    'https://www.pexels.com/photo/spiral-galaxy-illustration-in-deep-space-32961169/',
    'https://images.pexels.com/photos/32961169/pexels-photo-32961169/free-photo-of-spiral-galaxy-illustration-in-deep-space.png',
    'กาแล็กซีกังหันในอวกาศลึก', 'แผงคอสมอส แพ็ก Studio และการ์ดระดับสูง'),
  pexels('starsVertical', 'Stars in Space', 'Iceberg San',
    'https://www.pexels.com/photo/stars-in-space-26607691/',
    'https://images.pexels.com/photos/26607691/pexels-photo-26607691/free-photo-of-stars-in-space.png',
    'ดาวเต็มท้องฟ้าแนวตั้ง', 'การ์ดดาวและแผงแนวตั้ง'),
  pexels('galaxies', 'Galaxies and Stars', 'Daniel Cid',
    'https://www.pexels.com/photo/galaxies-and-stars-17662494/',
    'https://images.pexels.com/photos/17662494/pexels-photo-17662494/free-photo-of-galaxies-and-stars.jpeg',
    'กาแล็กซีและดาวหลายดวง', 'แผงเรืองแสงและการ์ดเมืองดาว'),
  pexels('catNeon', 'Fluffy Cat in Rainbow Neon Light', 'Nikita',
    'https://www.pexels.com/photo/fluffy-cat-in-rainbow-neon-light-34216550/',
    'https://images.pexels.com/photos/34216550/pexels-photo-34216550/free-photo-of-fluffy-cat-in-rainbow-neon-light.jpeg',
    'แมวขนฟูใต้แสงนีออนหลายสี', 'รูปย่อแผง รูปประจำร้าน และการ์ดแมว'),
  pexels('catSign', 'Red Lucky Cat Neon Sign', 'Momo',
    'https://www.pexels.com/photo/red-lucky-cat-neon-sign-2256259/',
    'https://images.pexels.com/photos/2256259/pexels-photo-2256259.jpeg',
    'ป้ายนีออนแมวกวักสีแดง', 'แผงร้านและชุดการ์ดประกาศ'),
  pexels('catBangkokNight', 'Street Cat Walking at Night in Bangkok', 'Aarin Husain',
    'https://www.pexels.com/photo/street-cat-walking-at-night-in-bangkok-30728872/',
    'https://images.pexels.com/photos/30728872/pexels-photo-30728872/free-photo-of-street-cat-walking-at-night-in-bangkok.jpeg',
    'แมวเดินกลางคืนในกรุงเทพฯ', 'การ์ดฤดูฝนเท่านั้น ไม่ใช้เป็นภาพหัวแผงแล้ว เป็นกรุงเทพฯ จริง'),
  pexels('catPink', 'Black and White Cat', 'Kanashi',
    'https://www.pexels.com/photo/black-and-white-cat-16101244/',
    'https://images.pexels.com/photos/16101244/pexels-photo-16101244/free-photo-of-black-and-white-cat.jpeg',
    'แมวขาวดำตาเหลืองบนพื้นหลังชมพูอ่อน', 'การ์ดแสงชมพูและแพ็กฟรี'),
  pexels('catFunnyPink', 'Brown Tabby Cat Making Funny Face', 'Anna Shvets',
    'https://www.pexels.com/photo/brown-tabby-cat-making-funny-face-4587953/',
    'https://images.pexels.com/photos/4587953/pexels-photo-4587953.jpeg',
    'แมวลายเสือใส่เครื่องหัวสีชมพูบนพื้นหลังพาสเทล', 'การ์ดกิจกรรมและรูปตัวอย่างหน้าแรก'),
  pexels('auroraNight', 'Aurora Borealis at Night', 'Tobias Bjørkli',
    'https://www.pexels.com/photo/aurora-borealis-at-night-1663376/',
    'https://images.pexels.com/photos/1663376/pexels-photo-1663376.jpeg',
    'แสงเหนือสีเขียวบนท้องฟ้ายามค่ำคืน', 'แผงออโรรา แพ็ก Pro และการ์ดป่าแสงเหนือ'),
  pexels('auroraLake', 'Aurora Borealis on Night Sky', 'stein egil liland',
    'https://www.pexels.com/photo/aurora-borealis-on-night-sky-15048752/',
    'https://images.pexels.com/photos/15048752/pexels-photo-15048752/free-photo-of-aurora-borealis-on-night-sky.jpeg',
    'แสงเหนือเหนือภูเขาหิมะและทะเลสาบ', 'การ์ดแสงเหนือ'),
  pexels('auroraIceland', 'Northern Lights in Iceland', 'Gylfi Gylfason',
    'https://www.pexels.com/photo/northern-lights-in-iceland-17315707/',
    'https://images.pexels.com/photos/17315707/pexels-photo-17315707/free-photo-of-aurora-borealis-on-night-sky.jpeg',
    'แสงเหนือในไอซ์แลนด์', 'การ์ดแสงเหนือระดับสูง'),
  pexels('auroraGreen', 'Green Aurora Borealis on Night Sky', 'Stijn Dijkstra',
    'https://www.pexels.com/photo/green-aurora-borealis-on-night-sky-16747785/',
    'https://images.pexels.com/photos/16747785/pexels-photo-16747785/free-photo-of-green-aurora-borealis-on-night-sky.jpeg',
    'แสงเหนือสีเขียวและม่วงใต้ท้องฟ้าที่มีดาว', 'การ์ดป่าแสงเหนือและแผงออโรรา'),
  pexels('shipGolden', 'Silhouette of a Pirate Ship Sailing on Sea During Golden Hour', 'Drais Pereyra',
    'https://www.pexels.com/photo/silhouette-of-a-pirate-ship-sailing-on-sea-during-golden-hour-7113306/',
    'https://images.pexels.com/photos/7113306/pexels-photo-7113306.jpeg',
    'เงาเรือใบแล่นบนทะเลช่วงแสงทอง', 'การ์ดท่าเรือเมฆ'),
  pexels('shipSquare', 'Silhouette of a Pirate Ship Sailing on Sea During Golden Hour', 'Curioso Photography',
    'https://www.pexels.com/photo/silhouette-of-a-pirate-ship-sailing-on-sea-during-golden-hour-343701/',
    'https://images.pexels.com/photos/343701/pexels-photo-343701.jpeg',
    'เงาเรือใบยามพระอาทิตย์ตก', 'การ์ดเรือตำนานและรูปแชร์'),
  pexels('bangkokStorm', 'Dramatic Skyline View of Bangkok Cityscape', 'Follow Fauzia',
    'https://www.pexels.com/photo/dramatic-skyline-view-of-bangkok-cityscape-32339581/',
    'https://images.pexels.com/photos/32339581/pexels-photo-32339581/free-photo-of-dramatic-skyline-view-of-bangkok-cityscape.jpeg',
    'เส้นขอบฟ้ากรุงเทพฯ ใต้เมฆพายุ', 'การ์ดพายุเท่านั้น ไม่ใช้เป็นภาพหัวแผงแล้ว เป็นเมืองจริงเทาหม่น'),
  pexels('balloonCity', 'Hot Air Balloon Flying in Sky', 'FranDany',
    'https://www.pexels.com/photo/hot-air-balloon-flying-in-sky-26131289/',
    'https://images.pexels.com/photos/26131289/pexels-photo-26131289/free-photo-of-hot-air-balloon-flying-in-sky.jpeg',
    'บอลลูนลอยเหนือเมือง', 'การ์ดเมืองลอยฟ้าเท่านั้น ไม่ใช้เป็นภาพหัวแผงแล้ว สีซีด'),
  pexels('lanterns', 'Flying Lanterns at Night', 'Alex Hussein',
    'https://www.pexels.com/photo/flying-lanterns-at-night-2797789/',
    'https://images.pexels.com/photos/2797789/pexels-photo-2797789.jpeg',
    'โคมลอยหลายดวงสว่างกลางท้องฟ้ายามค่ำคืน', 'การ์ดหอระฆังดาวและเทศกาล'),
  pexels('pinkSky', 'Magnificent Cloudy Sky at Sunset', 'ArtHouse Studio',
    'https://www.pexels.com/photo/magnificent-cloudy-sky-at-sunset-4534134/',
    'https://images.pexels.com/photos/4534134/pexels-photo-4534134.jpeg',
    'เมฆสีชมพูและฟ้าอ่อนยามพระอาทิตย์ตก', 'การ์ดฟ้าชมพูเท่านั้น ไม่ใช้เป็นภาพหัวแผงแล้ว สีซีด'),
  pexels('clockStars', 'Starry Night Over a Clock', 'John Fernald',
    'https://www.pexels.com/photo/starry-night-over-a-clock-6185081/',
    'https://images.pexels.com/photos/6185081/pexels-photo-6185081.jpeg',
    'ทางช้างเผือกเรียงเหนือเรือนนาฬิกาใต้ท้องฟ้าที่มีดาว', 'การ์ดหอระฆังดาว'),
  pexels('gamingSetup', 'A Gaming Computer Set Up', 'Ron Lach',
    'https://www.pexels.com/photo/a-gaming-computer-set-up-7858743/',
    'https://images.pexels.com/photos/7858743/pexels-photo-7858743.jpeg',
    'ชุดคอมพิวเตอร์เล่นเกมแสงนีออน', 'สินค้าจัดเซิร์ฟเวอร์และชุดโค้ดตกแต่ง'),
  pexels('gamingRoom', 'Minimalist Interior Design of Room with Desktop Gaming Computer on Table', 'Isabella Mendes',
    'https://www.pexels.com/photo/minimalist-interior-design-of-room-with-desktop-gaming-computer-on-table-13071304/',
    'https://images.pexels.com/photos/13071304/pexels-photo-13071304.jpeg',
    'ห้องคอมพิวเตอร์เล่นเกมแสงนีออนแบบเรียบ', 'สินค้าจัดเซิร์ฟเวอร์ Pro'),
  pexels('streamDesk', 'A Desktop Computer and Microphone on the Desk', 'Maurício Mascaro',
    'https://www.pexels.com/photo/a-desktop-computer-and-microphone-on-the-desk-6489046/',
    'https://images.pexels.com/photos/6489046/pexels-photo-6489046.jpeg',
    'โต๊ะคอมพิวเตอร์และไมโครโฟนสำหรับสตรีม', 'สินค้าชุมชน แผงช่วยเหลือ และแผงเปิดตั๋วทั้งเว็บและ Discord'),
  pexels('aiHand', 'Robot Pointing on a Wall', 'Tara Winstead',
    'https://www.pexels.com/photo/robot-pointing-on-a-wall-8386440/',
    'https://images.pexels.com/photos/8386440/pexels-photo-8386440.jpeg',
    'มือหุ่นยนต์แตะเครือข่ายดิจิทัล', 'สินค้า AI Pro และแผง AI'),
  pexels('aiRobot', 'White AI Robot on the Stairs', 'Kindel Media',
    'https://www.pexels.com/photo/white-ai-robot-on-the-stairs-9026285/',
    'https://images.pexels.com/photos/9026285/pexels-photo-9026285.jpeg',
    'หุ่นยนต์ AI สีขาวบนบันได', 'สินค้า AI Starter'),
  pexels('aiPortrait', 'Portrait of a Humanoid Robot', 'igovar',
    'https://www.pexels.com/photo/portrait-of-a-humanoid-robot-18799044/',
    'https://images.pexels.com/photos/18799044/pexels-photo-18799044/free-photo-of-portrait-of-a-humanoid-robot.jpeg',
    'ภาพใกล้หุ่นยนต์รูปร่างคล้ายมนุษย์', 'สินค้า AI ระดับสูง'),
  pexels('shopPhone', 'Credit Cards and a Smartphone on a White Wall', 'Ivan S',
    'https://www.pexels.com/photo/credit-cards-and-a-smartphone-on-a-white-wall-7621381/',
    'https://images.pexels.com/photos/7621381/pexels-photo-7621381.jpeg',
    'สมาร์ตโฟนร้านค้าออนไลน์และบัตร', 'แผงร้านและสินค้าจ่ายเงิน'),
  pexels('shopCart', 'Person People Woman Smartphone', 'Nataliya Vaitkevich',
    'https://www.pexels.com/photo/person-people-woman-smartphone-6214461/',
    'https://images.pexels.com/photos/6214461/pexels-photo-6214461.jpeg',
    'รถเข็นช้อปปิ้งจิ๋ว บัตร และสมาร์ตโฟน', 'ตะกร้าสินค้าและแผงร้าน'),
  commons('auroraCc0', 'Colorful aurora borealis', 'Alan Labisch',
    'https://commons.wikimedia.org/wiki/File:Colorful_aurora_borealis_(Unsplash).jpg',
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/bf/Colorful_aurora_borealis_%28Unsplash%29.jpg/960px-Colorful_aurora_borealis_%28Unsplash%29.jpg',
    'แสงเหนือหลากสี', 'การ์ดแสงเหนือ'),
  commons('auroraLofoten', 'Aurora over Flakstad, Lofoten', 'Johannes Groll',
    'https://commons.wikimedia.org/wiki/File:Lofoten%2C_Norway_%28Unsplash%29.jpg',
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/86/Lofoten%2C_Norway_%28Unsplash%29.jpg/960px-Lofoten%2C_Norway_%28Unsplash%29.jpg',
    'แสงเหนือเหนือโลโฟเทน ประเทศนอร์เวย์', 'การ์ดแสงเหนือ'),
  commons('auroraPublic', 'Northern lights scenic aurora borealis', 'Primmer, Rich and Rose, U.S. Fish and Wildlife Service',
    'https://commons.wikimedia.org/wiki/File:Northern_lights_scenic_aurora_borealis.jpg',
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/2b/Northern_lights_scenic_aurora_borealis.jpg/960px-Northern_lights_scenic_aurora_borealis.jpg',
    'แสงเหนือเหนือภูมิประเทศยามค่ำคืน', 'การ์ดแสงเหนือ', PD, PD_URL),
  commons('tallShip', 'Brazilian Tall Ship Cisne Branco', 'Bruce Bodner',
    'https://commons.wikimedia.org/wiki/File:CisneBranco07.jpg',
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/2d/CisneBranco07.jpg/960px-CisneBranco07.jpg',
    'เรือใบเสาสูงบนทะเล', 'การ์ดท่าเรือเมฆ', PD, PD_URL),
  commons('royalCharles', 'Schip de Royal Charles, 1672', 'Abraham Storck / Rijksmuseum',
    'https://commons.wikimedia.org/wiki/File:Schip_de_Royal_Charles,_RP-T-00-256.jpg',
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/7/75/Schip_de_Royal_Charles%2C_RP-T-00-256.jpg/960px-Schip_de_Royal_Charles%2C_RP-T-00-256.jpg',
    'ภาพเรือใบโบราณบนทะเล', 'การ์ดเรือตำนาน'),
  commons('omegaNebula', 'The Omega Nebula', 'NASA, ESA, STScI และทีม ACS',
    'https://commons.wikimedia.org/wiki/File:The_Omega_Nebula-_Hotbed_of_Star_Formation_(2002-11-1186).jpg',
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/4/4a/The_Omega_Nebula-_Hotbed_of_Star_Formation_%282002-11-1186%29.jpg/960px-The_Omega_Nebula-_Hotbed_of_Star_Formation_%282002-11-1186%29.jpg',
    'เนบิวลาโอเมกาซึ่งเป็นแหล่งกำเนิดดาว', 'การ์ดเนบิวลาและแผงอวกาศ', PD, PD_URL),
  commons('auroraLapland', 'Aurora borealis over Lapland', 'Vincent Guth',
    'https://commons.wikimedia.org/wiki/File:Aurora_borealis_over_Lapland_(Unsplash).jpg',
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ae/Aurora_borealis_over_Lapland_%28Unsplash%29.jpg/960px-Aurora_borealis_over_Lapland_%28Unsplash%29.jpg',
    'แสงเหนือโค้งเหนือป่าหิมะแลปแลนด์และดาวเต็มฟ้า', 'ภาพหัวแผงคู่มือเริ่มต้น'),
  commons('auroraJilden', 'Anders Jildén 2015-07-01 (Unsplash jOR1DxGeWU4)', 'Anders Jildén',
    'https://commons.wikimedia.org/wiki/File:Anders_Jild%C3%A9n_2015-07-01_(Unsplash_jOR1DxGeWU4).jpg',
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/81/Anders_Jild%C3%A9n_2015-07-01_%28Unsplash_jOR1DxGeWU4%29.jpg/960px-Anders_Jild%C3%A9n_2015-07-01_%28Unsplash_jOR1DxGeWU4%29.jpg',
    'แสงเหนือเขียวม่วงพาดท้องฟ้ายามค่ำคืน', 'ภาพหัวแผงช่วยเหลือ'),
  commons('auroraDahlberg', 'Aleks Dahlberg 2017 (Unsplash)', 'Aleks Dahlberg',
    'https://commons.wikimedia.org/wiki/File:Aleks_Dahlberg_2017_(Unsplash).jpg',
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/9/9c/Aleks_Dahlberg_2017_%28Unsplash%29.jpg/960px-Aleks_Dahlberg_2017_%28Unsplash%29.jpg',
    'แสงเหนือสะท้อนผิวน้ำนิ่งใต้ท้องฟ้าที่มีดาว', 'ภาพหัวแผงลบห้องและยศ'),
  commons('auroraVerdoorn', 'Blake Richard Verdoorn 2015-07-15 (Unsplash)', 'Blake Richard Verdoorn',
    'https://commons.wikimedia.org/wiki/File:Blake_Richard_Verdoorn_2015-07-15_(Unsplash).jpg',
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/6/60/Blake_Richard_Verdoorn_2015-07-15_%28Unsplash%29.jpg/960px-Blake_Richard_Verdoorn_2015-07-15_%28Unsplash%29.jpg',
    'แสงเหนือเขียวอ่อนเหนือทะเลสาบและดาวเต็มฟ้า', 'ภาพหัวแผงกัน raid'),
  commons('blackCatCc0', 'Black barn cat', 'Lisafern / Lisa Redfern',
    'https://commons.wikimedia.org/wiki/File:Black_barn_cat_-_Public_Domain_(2014_photo;_cropped_2022).jpg',
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/25/Black_barn_cat_-_Public_Domain_%282014_photo%3B_cropped_2022%29.jpg/960px-Black_barn_cat_-_Public_Domain_%282014_photo%3B_cropped_2022%29.jpg',
    'แมวดำมองกล้อง', 'การ์ดแมวและรูปประจำร้านสำรอง'),
  commons('orangeCatCc0', 'Red tabby', 'Octahedron80',
    'https://commons.wikimedia.org/wiki/File:Red_tabby.jpg',
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a5/Red_tabby.jpg/960px-Red_tabby.jpg',
    'แมวส้มลายเสือที่หัวหิน', 'การ์ดแมว'),
  commons('catPortraitCc0', 'Cat portrait', 'Roy Tanck',
    'https://commons.wikimedia.org/wiki/File:Cat_portrait_(17236370444).jpg',
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/e/ec/Cat_portrait_%2817236370444%29.jpg/960px-Cat_portrait_%2817236370444%29.jpg',
    'ภาพใกล้ใบหน้าแมว', 'การ์ดแมวและรูปย่อสำรอง')
]);

export const FREE_IMAGE_BY_KEY = Object.freeze(Object.fromEntries(FREE_IMAGES.map(item => [item.key, item])));

const clampSize = (value, fallback, min, max) => {
  const number = Math.round(Number(value) || fallback);
  return Math.max(min, Math.min(max, number));
};

// Wikimedia เสิร์ฟไฟล์ย่อเฉพาะขนาดมาตรฐานชุดนี้เท่านั้น ขนาดอื่นตอบ 400
// ตรวจจริง 22 ธันวาคม 2026: 600px และ 1200px ตอบ 400 ทุกใบ ส่วน
// 500px 960px 1280px และ 1920px ตอบ 200 ทุกใบ จึงปัดขึ้นไปขนาด
// มาตรฐานถัดไปเสมอ ภาพที่ได้ใหญ่กว่าที่ขอเล็กน้อยจึงคม ไม่เบลอ
export const WIKIMEDIA_THUMB_WIDTHS = Object.freeze([120, 250, 330, 500, 960, 1280, 1920, 3840]);

export function wikimediaThumbWidth(width) {
  const w = clampSize(width, 960, 80, 2400);
  return WIKIMEDIA_THUMB_WIDTHS.find(size => size >= w) || 3840;
}

export function freeImageUrl(key, width = 1200, height = 675) {
  const item = FREE_IMAGE_BY_KEY[key] || FREE_IMAGE_BY_KEY.nebula;
  const w = clampSize(width, 1200, 80, 2400);
  const h = clampSize(height, 675, 80, 2400);
  if (item.directUrl.includes('images.pexels.com')) {
    return `${item.directUrl}?auto=compress&cs=tinysrgb&w=${w}&h=${h}&fit=crop`;
  }
  // ไฟล์ย่อของ Wikimedia ใช้เฉพาะขนาดมาตรฐาน ไม่แก้ตัวภาพเอง
  return item.directUrl.replace(/\/\d+px-/, `/${wikimediaThumbWidth(w)}px-`);
}

// แบนเนอร์หัวแผง Discord เป็นภาพแฟนตาซีท้องฟ้าแสงเหนือดาว ขนาด 1200×400
// จากทะเบียนภาพฟรีมีสิทธิ์ อิโมจิเคลื่อนไหวไฟล์ 512 จุดภาพขยายเต็มแถบ
// แล้วเบลอ จึงอยู่เฉพาะปุ่มกับรูปย่อเล็ก ไม่วางเป็นภาพใหญ่หัวแผงอีก
export const PANEL_BANNER_URL = freeImageUrl('catGalaxy', 1200, 400);
export const PANEL_THUMBNAIL_URL = freeImageUrl('catNeon', 512, 512);
export const BRAND_AVATAR_URL = freeImageUrl('catNeon', 512, 512);
export const BRAND_COVER_URL = freeImageUrl('catGalaxy', 1600, 900);
export const CARD_BACK_URL = freeImageUrl('nebula', 600, 840);
export const CARD_SHARE_URL = freeImageUrl('shipSquare', 1200, 630);
export const SHOP_BANNER_URL = freeImageUrl('lanterns', 1200, 400);

// รูปสำรองสลับแหล่งกัน รูปหลักอยู่ Pexels สำรองใบแรกอยู่ Wikimedia
// และกลับกัน แหล่งหนึ่งล่มทั้งแหล่ง อีกแหล่งยังเสิร์ฟต่อได้
export const FREE_IMAGE_FALLBACK_POOL = Object.freeze([
  'nebula', 'auroraCc0', 'catGalaxy', 'blackCatCc0', 'spiralGalaxy', 'omegaNebula'
]);

export function freeImageFallbackKeys(key) {
  const primary = FREE_IMAGE_BY_KEY[key] ? key : 'nebula';
  return FREE_IMAGE_FALLBACK_POOL.filter(item => item !== primary);
}

export function freeImageFallbackUrl(key, width = 1200, height = 675) {
  return freeImageUrl(freeImageFallbackKeys(key)[0], width, height);
}

// ลำดับลองโหลด รูปหลักก่อน แล้วไล่รูปสำรองในทะเบียนจนหมด
// เว็บใช้สลับเองเมื่อรูปหลักโหลดพัง ไม่โชว์กรอบแตก
export function freeImageChainUrls(key, width = 1200, height = 675) {
  const primary = FREE_IMAGE_BY_KEY[key] ? key : 'nebula';
  return [primary, ...freeImageFallbackKeys(primary)]
    .map(item => freeImageUrl(item, width, height));
}

export function registeredFreeImageKey(value) {
  const text = String(value || '');
  const found = FREE_IMAGES.find(item => {
    if (text.startsWith(item.directUrl)) return true;
    const base = item.directUrl.replace(/\/\d+px-/, '/');
    return text.replace(/\/\d+px-/, '/').startsWith(base);
  });
  return found ? found.key : '';
}

// รูปอะไรก็ได้ที่กำลังจะโชว์ คืนลำดับสำรองต่อท้ายให้เสมอ
// รูปอัปโหลดเองพังก็ตกไปรูปทะเบียน ไม่ค้างกรอบแตก
export function imageFallbackChainUrls(value, width = 1200, height = 675) {
  const primary = String(value || '').trim();
  const key = registeredFreeImageKey(primary);
  const fallbacks = (key ? freeImageFallbackKeys(key) : FREE_IMAGE_FALLBACK_POOL)
    .map(item => freeImageUrl(item, width, height))
    .filter(url => url !== primary);
  return primary ? [primary, ...fallbacks] : fallbacks;
}

export const PANEL_FALLBACK_URL = freeImageFallbackUrl('catGalaxy', 1200, 400);

// แบนเนอร์ประจำแผงแต่ละใบ ทุกแผงใช้ภาพเมือง/ท้องฟ้าธีมเมืองลอยฟ้า
// จากทะเบียนภาพฟรีมีสิทธิ์ ขนาดพอดีแถบหัวแผงจึงคมไม่เบลอ
// อิโมจิเคลื่อนไหวประจำแผงอยู่บนปุ่มกับรูปย่อเล็กแทน ดู animatedEmoji.js
export const PANEL_IMAGE_KEYS = Object.freeze({
  main: 'catGalaxy',
  control: 'auroraNight',
  guide: 'auroraLapland',
  template: 'starsVertical',
  settings: 'auroraGreen',
  shop: 'lanterns',
  shop_home: 'lanterns',
  stock: 'shipGolden',
  guard: 'auroraIceland',
  role_shop: 'auroraCc0',
  roleshop: 'auroraCc0',
  welcome: 'auroraLofoten',
  simulated: 'galaxies',
  testmode: 'galaxies',
  support: 'auroraJilden',
  cleanup: 'auroraDahlberg',
  verify: 'auroraLake',
  antiraid: 'auroraVerdoorn',
  ticket: 'clockStars',
  faq: 'auroraPublic',
  cards: 'spiralGalaxy',
  cat: 'spiralGalaxy',
  ai: 'nebula'
});

// ภาพหัวรุ่นก่อนที่เลิกใช้ แผงเก่าที่ยังค้างภาพพวกนี้ต้องรีเฟรชเอง
// เมืองจริงเทาหม่น แมวกรุงเทพฯ บอลลูนซีด ฟ้าชมพูซีด ป้ายนีออนร้านจริง
// และภาพห้องเกม/โต๊ะสตรีม ไม่ใช่แฟนตาซีแสงเหนือดาวตามธีมแผงอีกต่อไป
// เดิม catBangkokNight ไม่ได้อยู่ในชุดนี้ แผงต้อนรับ ยืนยัน ติดต่อ
// การ์ด และห้องใช้งานที่ค้างภาพกรุงเทพฯ ใบเดียวกันเลยไม่ถูกสลับ
export const RETIRED_PANEL_IMAGE_KEYS = Object.freeze([
  'bangkokStorm', 'catBangkokNight', 'balloonCity', 'pinkSky', 'catSign',
  'gamingSetup', 'gamingRoom', 'streamDesk'
]);

export function panelImageUrl(panel, width = 1200, height = 400) {
  return freeImageUrl(PANEL_IMAGE_KEYS[panel] || 'catGalaxy', width, height);
}

export function panelImageFallbackUrl(panel, width = 1200, height = 400) {
  return freeImageFallbackUrl(PANEL_IMAGE_KEYS[panel] || 'catGalaxy', width, height);
}

// เครดิตภาพหัวแผง ชื่อภาพ ผู้สร้าง และสิทธิ์จากทะเบียนเดียวกัน
export function panelImageCredit(panel) {
  const item = FREE_IMAGE_BY_KEY[PANEL_IMAGE_KEYS[panel] || 'catGalaxy'];
  return item ? `ภาพหัว ${item.title} โดย ${item.creator} (${item.license})` : '';
}

// เครดิตจากลิงก์ภาพที่กำลังโชว์จริง ภาพนอกทะเบียนคืนค่าว่าง
// ไม่แต่งเครดิตให้ภาพที่เจ้าของตั้งเองหรือภาพที่ไม่รู้แหล่ง
export function panelImageCreditForUrl(url) {
  const item = FREE_IMAGE_BY_KEY[registeredFreeImageKey(url)];
  return item ? `ภาพหัว ${item.title} โดย ${item.creator} (${item.license})` : '';
}

export const TICKET_PANEL_IMAGE_KEY = PANEL_IMAGE_KEYS.ticket;
export const TICKET_PANEL_IMAGE_URL = panelImageUrl('ticket', 1200, 400);
export const TICKET_PANEL_FALLBACK_URL = panelImageFallbackUrl('ticket', 1200, 400);
export const WELCOME_PANEL_IMAGE_URL = panelImageUrl('welcome', 1200, 400);
export const VERIFY_PANEL_IMAGE_URL = panelImageUrl('verify', 1200, 400);
export const CARDS_PANEL_IMAGE_URL = panelImageUrl('cards', 1200, 400);
// รูปหัวคู่มือเริ่มต้นเป็นแสงเหนือแลปแลนด์ของตัวเอง ไม่ซ้ำแผงหลัก
// ตัวตรวจแผงเก่าเทียบภาพหัวกับภาพประจำระบบตรง ๆ รูปเก่าจึงถูกรีเฟรช
export const GUIDE_PANEL_IMAGE_KEY = PANEL_IMAGE_KEYS.guide;
export const GUIDE_PANEL_IMAGE_URL = panelImageUrl('guide', 1200, 400);
export const GUIDE_PANEL_FALLBACK_URL = panelImageFallbackUrl('guide', 1200, 400);

export const BANNER_IMAGE_KEYS = Object.freeze({
  cosmos: 'spiralGalaxy',
  aurora: 'auroraNight',
  grid: 'gamingSetup',
  nebula: 'nebula',
  paw: 'catNeon',
  glow: 'galaxies',
  'home-mascot': 'catGalaxy',
  'shop-mascot': 'catSign'
});

export const CARD_IMAGE_KEYS = Object.freeze({
  luma_prao: 'catGalaxy',
  luma_thian: 'lanterns',
  luma_nara: 'lanterns',
  luma_first_light: 'pinkSky',
  luma_pink_sky: 'catPink',
  port_wind: 'shipGolden',
  port_kirin: 'tallShip',
  port_maliwan: 'catBangkokNight',
  port_storm: 'bangkokStorm',
  port_legend: 'royalCharles',
  bell_arin: 'clockStars',
  bell_sai: 'lanterns',
  bell_echo: 'starsVertical',
  bell_midnight: 'omegaNebula',
  aurora_pha: 'auroraGreen',
  aurora_nam: 'auroraLake',
  aurora_river: 'auroraLofoten',
  aurora_king: 'auroraIceland',
  drift_sun: 'pinkSky',
  drift_summer: 'auroraLake',
  drift_rain: 'catBangkokNight',
  drift_rain_pink: 'catFunnyPink',
  drift_winter: 'auroraPublic',
  drift_newyear: 'lanterns',
  back: 'nebula',
  share: 'shipSquare',
  'shop-banner': 'catSign'
});

const CARD_FALLBACK_KEYS = Object.freeze([
  'catGalaxy', 'auroraCc0', 'shipGolden', 'clockStars', 'pinkSky',
  'blackCatCc0', 'omegaNebula', 'lanterns', 'orangeCatCc0', 'galaxies'
]);

export function cardImageKey(cardId) {
  const id = String(cardId || '').toLowerCase();
  if (CARD_IMAGE_KEYS[id]) return CARD_IMAGE_KEYS[id];
  let hash = 0;
  for (const ch of id || 'meovv') hash = ((hash * 31) + ch.codePointAt(0)) >>> 0;
  return CARD_FALLBACK_KEYS[hash % CARD_FALLBACK_KEYS.length];
}

export function cardImageUrl(cardId, width = 600, height = 840) {
  return freeImageUrl(cardImageKey(cardId), width, height);
}

export function cardImageFallbackUrl(cardId, width = 600, height = 840) {
  return freeImageFallbackUrl(cardImageKey(cardId), width, height);
}

export function cardImageChainUrls(cardId, width = 600, height = 840) {
  return freeImageChainUrls(cardImageKey(cardId), width, height);
}

export const PRODUCT_IMAGE_KEYS = Object.freeze({
  plan_free: 'catPink',
  plan_pro_30d: 'auroraNight',
  plan_studio_30d: 'spiralGalaxy',
  nitro_promo_pack: 'gamingSetup',
  studio_card_set: 'pinkSky',
  server_pro_bundle: 'gamingRoom',
  ai_starter_50k: 'aiRobot',
  ai_pro_250k: 'aiHand'
});

export function productImageKey(productId) {
  const id = String(productId || '').toLowerCase();
  if (PRODUCT_IMAGE_KEYS[id]) return PRODUCT_IMAGE_KEYS[id];
  if (/ai.*(ultra|flagship|premium|pro)|ultra|flagship/.test(id)) return 'aiPortrait';
  if (/ai|credit|token|quota/.test(id)) return 'aiHand';
  if (/card|studio|banner/.test(id)) return 'pinkSky';
  if (/server|service/.test(id)) return 'gamingRoom';
  const pool = ['shopPhone', 'shopCart', 'gamingSetup', 'catSign', 'spiralGalaxy', 'auroraNight'];
  let hash = 0;
  for (const ch of id || 'meovv') hash = ((hash * 31) + ch.codePointAt(0)) >>> 0;
  return pool[hash % pool.length];
}

export function productImageUrl(productId, width = 1200, height = 675) {
  return freeImageUrl(productImageKey(productId), width, height);
}

export function productImageChainUrls(productId, width = 1200, height = 675) {
  return freeImageChainUrls(productImageKey(productId), width, height);
}

// ลิงก์รุ่นเก่าที่ค้างในฐานข้อมูล แผง Discord และข้อความเดิม
// แปลงเป็นรูปแจกฟรีชุดเดียวกัน แผงเก่าจะได้ไม่ค้างรูปวาดเองหรือกรอบพัง
export function legacyFreeImageUrl(value, width = 1200, height = 675) {
  let pathname = '';
  let hostname = '';
  const raw = String(value || '');
  try {
    const url = new URL(raw, 'https://meovvverse.ai.studio');
    pathname = url.pathname.toLowerCase();
    hostname = url.hostname.toLowerCase();
  } catch {
    return '';
  }
  const ours = !/^https?:\/\//i.test(raw)
    || hostname === 'meovvverse.ai.studio'
    || hostname.endsWith('.run.app')
    || hostname === 'localhost';
  const banner = pathname.match(/^\/banner\/([^/]+)\.(svg|png|jpe?g|webp|gif)$/);
  if (banner) {
    // ลิงก์ PNG บนโดเมนสาธารณะของร้านเองใช้ต่อได้ เซิร์ฟเวอร์พาไปรูปแจกฟรีให้
    if (!ours && banner[2] === 'png') return '';
    return freeImageUrl(BANNER_IMAGE_KEYS[banner[1]] || 'nebula', width, height);
  }
  const card = pathname.match(/^\/cards\/luma\/([^/]+)\.(svg|png|jpe?g|webp|gif)$/);
  if (card && !ours && card[2] === 'png') return '';
  if (card) {
    if (card[1] === 'share') return freeImageUrl('shipSquare', 1200, 630);
    if (card[1] === 'shop-banner') return freeImageUrl('catSign', 1200, 400);
    return cardImageUrl(card[1], width === 1200 ? 600 : width, height === 675 ? 840 : height);
  }
  if (/^\/brand\/[^/]+\.(?:svg|png|jpe?g|webp|gif)$/.test(pathname)) {
    return pathname.includes('avatar') ? freeImageUrl('catNeon', 512, 512) : freeImageUrl('catGalaxy', width, height);
  }
  if (/^\/file_[a-z0-9_-]+\.gif$/.test(pathname)) return PANEL_BANNER_URL;
  if (pathname === '/meovv-cat.gif') return 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f431/512.gif';
  if (pathname === '/meovv-cat-heart.gif') return 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f63b/512.gif';
  if (pathname === '/meovv-aurora.jpg' || pathname === '/meovv-aurora.gif') return freeImageUrl('auroraNight', width, height);
  if (pathname === '/meovv-galaxy.jpg' || pathname === '/meovv-cyber.gif') return freeImageUrl('catGalaxy', width, height);
  if (pathname === '/meovv-shop.jpg' || pathname === '/meovv-vip.gif') return freeImageUrl('catSign', width, height);
  return '';
}

export function isRegisteredFreeImageUrl(value) {
  return Boolean(registeredFreeImageKey(value));
}

export function freeImageCredit(key) {
  const item = FREE_IMAGE_BY_KEY[key] || FREE_IMAGE_BY_KEY.nebula;
  return `ภาพ ${item.title} โดย ${item.creator} สิทธิ์ ${item.license} แหล่ง ${item.sourcePage}`;
}
