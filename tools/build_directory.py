"""Build data/directory.json from saved copies of the official pages, and check it against them.

Usage, from the repository root (needs only Python 3):
  python tools/build_directory.py raw data/directory.json <path to civic-library>/data/constitution.json

raw/ holds the text of each official page, one file per page (git-ignored, because the pages
name individual officers, and the directory does not). The build stops if:
- an address has a word that the office's own page does not have,
- a phone number or email is not on the office's own page,
- a phone number on a page is neither in the directory nor on the list of numbers left out,
- a state has no Legal Aid Council or Human Rights Commission office.
"""

import json
import re
import sys
from pathlib import Path

CHECKED_ON = "2026-12-23"
LAC = "https://legalaidcouncil.gov.ng/"
NHRC_OFFICES = "https://www.nhrc.gov.ng/index.php/regional-offices"

CAPITALS = {
    "Abia": "Umuahia", "Adamawa": "Yola", "Akwa Ibom": "Uyo", "Anambra": "Awka", "Bauchi": "Bauchi",
    "Bayelsa": "Yenagoa", "Benue": "Makurdi", "Borno": "Maiduguri", "Cross River": "Calabar",
    "Delta": "Asaba", "Ebonyi": "Abakaliki", "Edo": "Benin City", "Ekiti": "Ado Ekiti", "Enugu": "Enugu",
    "Gombe": "Gombe", "Imo": "Owerri", "Jigawa": "Dutse", "Kaduna": "Kaduna", "Kano": "Kano",
    "Katsina": "Katsina", "Kebbi": "Birnin Kebbi", "Kogi": "Lokoja", "Kwara": "Ilorin", "Lagos": "Ikeja",
    "Nasarawa": "Lafia", "Niger": "Minna", "Ogun": "Abeokuta", "Ondo": "Akure", "Osun": "Osogbo",
    "Oyo": "Ibadan", "Plateau": "Jos", "Rivers": "Port Harcourt", "Sokoto": "Sokoto", "Taraba": "Jalingo",
    "Yobe": "Damaturu", "Zamfara": "Gusau", "FCT": "Abuja",
}

# Legal Aid Council offices: page, state, town, name, address, phone. An empty phone means the
# page gives none. Names of officers are left out: a number belongs to the office's role.
STATE = "State office"
OFFICES = {
    "headquarters-and-abuja": [
        ("FCT", "Abuja", "Headquarters", "22 Port Harcourt Crescent, Off Gimbiya Crescent, Area 11 Garki, Abuja", "09030436616"),
        ("FCT", "Abuja", "FCT office", "Federal Secretariat Complex, Phase 1, Ground Floor, Abuja", "08037931603"),
        ("FCT", "Abuja", "Correctional Centre Decongestion Unit", "Federal Secretariat Complex, Phase 1, Ground Floor, Abuja", "08094499256"),
        ("FCT", "Garki", "Area 3 office", "Open University Office Complex, Area 3, Garki", "08028396869"),
        ("FCT", "Bwari", "Bwari Centre", "Bwari Area Council Secretariat", "07034502926"),
        ("FCT", "Gwagwalada", "Gwagwalada Centre", "Gwagwalada Area Council Secretariat", "08036785949"),
        ("FCT", "Karu", "Karu Centre", "Karu Local Government Secretariat, New Karu, Nasarawa State", "08036443090"),
    ],
    "south-west-zone-and-state-offices": [
        ("Lagos", "Ikoyi", STATE, "10 Okotie Eboh Road, South West Ikoyi, Lagos", "08059890539"),
        ("Lagos", "Badagry", "Badagry Centre", "Badagry, Lagos", "08035464273"),
        ("Ekiti", "Ado Ekiti", STATE, "10 Ajilosun Street, Ikere Road, Ado Ekiti", "07067976271"),
        ("Ogun", "Abeokuta", STATE, "Room 201-204, Federal Secretariat Complex, Abeokuta", "08034714206"),
        ("Ondo", "Akure", STATE, "Rooms 220-225, 2nd Floor, Federal Secretariat Complex, Igbatoro Road, Akure", "08060296865"),
        ("Ondo", "Owo", "Owo Centre", "Old NRC Building, Oke-Ogun, Owo", ""),
        ("Osun", "Osogbo", STATE, "Block E, Room 8-9, Ministry of Justice Building, State Secretariat, Abere, Osogbo", "08023824598"),
        ("Oyo", "Ibadan", STATE, "Ministry of Justice Annex, State Secretariat, Ibadan", "07038222295"),
        ("Oyo", "Moniya", "Akinyele Centre", "Moniya Community Centre, Akinyele Local Government, Ibadan", "09038135717"),
    ],
    "south-south-zone-and-state-offices": [
        ("Delta", "Asaba", STATE, "Ground Floor, Federal Secretariat Complex, Asaba", "08032065410"),
        ("Delta", "Warri", "Warri Centre", "High Court of Justice, Effurun, Warri", "08033780993"),
        ("Edo", "Benin City", STATE, "2nd Floor, Federal Secretariat Complex, Auchi Road, Aduwawa, Benin City", "08034537752"),
        ("Edo", "Auchi", "Auchi Centre", "Behind FRSC Office, Off Ibienafe Road, Akhaluma Village, Auchi", "08038549906"),
        ("Akwa Ibom", "Uyo", STATE, "3rd Floor, Federal Secretariat Complex, 321 Abak Road, Uyo", "08035383985"),
        ("Bayelsa", "Yenagoa", STATE, "High Court Complex, Onopa, Yenagoa", "08035754605"),
        ("Bayelsa", "Sagbama", "Sagbama Centre", "Local Government Secretariat, Sagbama", "08033148893"),
        ("Cross River", "Calabar", STATE, "2nd Floor, Left Wing, Federal Secretariat Complex, Calabar", "08036259395"),
        ("Rivers", "Port Harcourt", STATE, "1st Floor, Block D Building, High Court Complex, Port Harcourt", "08033094558"),
        ("Rivers", "Abonnema", "Abonnema Centre", "Akuku Toru Local Government Secretariat, Abonnema", "08063673403"),
    ],
    "south-east-zone-and-state-offices": [
        ("Enugu", "Enugu", STATE, "Room 251-258, 2nd Floor, Federal Secretariat Complex, Enugu", "08037756450"),
        ("Abia", "Umuahia", STATE, "Room 34, School Road, Umuahia", "08032584103"),
        ("Anambra", "Awka", STATE, "Room 85A-87A, Ground Floor, Federal Secretariat, Off Aroma Junction, Awka", "08033459707"),
        ("Anambra", "Otuocha", "Otuocha Centre", "Anambra East Local Government Secretariat Premises, Otuocha", ""),
        ("Anambra", "Umuchukwu", "Umuchukwu Centre", "Umuchukwu, Orumba South L.G.A.", ""),
        ("Anambra", "Neni", "Neni Centre", "Town Hall Complex, Neni", "08062561701"),
        ("Imo", "Owerri", STATE, "State High Court Premises, Owerri", "08060384449"),
        ("Ebonyi", "Abakaliki", STATE, "Ground Floor, Ministry of Justice, Centenary City, Abakaliki", "08023671787"),
    ],
    "north-central-zone-and-state-offices": [
        ("Plateau", "Jos", STATE, "1st Floor, Ministry of Education Building, State Secretariat Complex, Jos", "07037713342"),
        ("Plateau", "Shendam", "Shendam Centre", "Local Government Secretariat Complex, Shendam", "08069651855"),
        ("Benue", "Makurdi", STATE, "Block GP, 508, Former Ministry of Finance, Makurdi", "08032101193"),
        ("Benue", "Katsina-Ala", "Katsina-Ala Centre", "Local Government Secretariat Complex, Katsina-Ala", "07039643966"),
        ("Kogi", "Lokoja", STATE, "Former Premises of Ministry of Commerce & Industry, Behind Sub-treasury, IBB Way, Lokoja", "08036517678"),
        ("Kwara", "Ilorin", STATE, "Governor's Office, Ahmadu Bello Way, G.R.A., Ilorin", "08035958595"),
        ("Nasarawa", "Lafia", STATE, "High Court 3 Annex, Opposite Dalhatu Araf Specialist Hospital (DASH), Shendam Road, Lafia", "08037002719"),
        ("Niger", "Minna", STATE, "8-83 Ground Floor, Federal Secretariat Complex, Minna", "07068875605"),
        ("Niger", "Suleja", "Suleja Centre", "Old Local Government Secretariat, Kantoma Bridge, Suleja", "08035926608"),
        ("Niger", "Bida", "Bida Centre", "Local Government Secretariat, Bida", "08037393273"),
    ],
    "north-east-zone-and-state-offices": [
        ("Adamawa", "Yola", STATE, "3rd Floor, Federal Secretariat Complex, Yola", "08036059657"),
        ("Borno", "Maiduguri", STATE, "Federal Secretariat Complex, Maiduguri", "08038040667"),
        ("Gombe", "Gombe", STATE, "Room 254 & 255, Federal Secretariat, Behind Bauchi Motor Park, Gombe", "08028785400"),
        ("Gombe", "Billiri", "Billiri Centre", "Opposite Unity Bank, Billiri", ""),
        ("Bauchi", "Bauchi", STATE, "Room 066-068, Ground Floor, Federal Secretariat Complex, Bauchi", "07060436585"),
        ("Bauchi", "Ningi", "Ningi Centre", "Gurama Hall, Along Ningi/Kano Road, Ningi", ""),
        ("Taraba", "Jalingo", STATE, "Beside LCCN Church (Former FIRS Office), Jakanda, Jalingo", "08065236682"),
        ("Yobe", "Damaturu", STATE, "Room 410, 3rd Floor, Federal Secretariat, Damaturu", ""),
    ],
    "north-west-zone-and-state-offices": [
        ("Kaduna", "Kaduna", STATE, "Room 323-328, 3rd Floor, Federal Secretariat Complex, Kawo Road, Kaduna", "08034664326"),
        ("Kaduna", "Kakuri", "Kaduna South Centre", "Kaduna South Local Government Secretariat, Kakuri, Kaduna", "08037310418"),
        ("Kaduna", "Kafanchan", "Kafanchan Centre", "Civil Defence Premises, Opposite FRSC Office, Kafanchan", "08034701644"),
        ("Kaduna", "Kujama", "Chikun Centre", "Chikun Local Government Secretariat, Kujama, Kaduna", "07039800073"),
        ("Jigawa", "Dutse", STATE, "2nd Floor, High Court Complex, Dutse", "08139207095"),
        ("Kano", "Kano", STATE, "1st Floor, Gidan Murtala, Kano", "08035320951"),
        ("Kano", "Ungogo", "Ungogo Centre", "Near Sharia Court, Ungogo, Kano", ""),
        ("Katsina", "Katsina", STATE, "Federal Secretariat Complex, Dandagoro, Kano Road, Katsina", "08032075770"),
        ("Sokoto", "Sokoto", STATE, "Federal Secretariat Complex, Sokoto", "07038639607"),
        ("Zamfara", "Gusau", STATE, "Room 45-48, 1st Floor, Yahaya Gusau Federal Secretariat, Gusau", "08025504709"),
        ("Kebbi", "Birnin Kebbi", STATE, "Old High Court Complex, Birnin Kebbi", "08037633906"),
    ],
}

# The Consumer Protection Commission's offices, from its contact page: state, town, name, address,
# phone, email. A zone's office serves every state in it. The page prints the North-East's email for
# Kano, so that office has none here.
CONSUMER_PAGE = "https://fccpc.gov.ng/about-us/contact/"
CONSUMER_OFFICES = [
    ("FCT", "Asokoro", "Headquarters", "23 Jimmy Carter Street, Asokoro, Abuja", "08056002020", "contact@fccpc.gov.ng"),
    ("Niger", "Minna", "North-Central zonal office", "1st Floor, A6 Abdullahi Kure House, Opposite WTC, Muazu Mohammed Road, Minna, Niger State", "08147170734", "northcentral@fccpc.gov.ng"),
    ("Bauchi", "Bauchi", "North-East zonal office", "No. 10 Judges Quarters, Danfodio Road, GRA, Bauchi", "08147170735", "northeast@fccpc.gov.ng"),
    ("Kano", "Kano", "North-West zonal office", "No. 3 Abdullahi Guda Street, Opposite Couscharis Motors, Kano", "08060774766", ""),
    ("Rivers", "Port Harcourt", "South-South zonal office", "12 Kala Street, off Ikwere Road, Port Harcourt", "08147170732", "southsouth@fccpc.gov.ng"),
    ("Anambra", "Awka", "South-East zonal office", "Opposite Government House, Enugu-Onitsha Expressway, Awka, Anambra State", "08034124060", "southeast@fccpc.gov.ng"),
    ("Lagos", "Ikeja", "South-West zonal office", "No. 17 Oremeta Street, off Opebi Link Bridge, Oregun, Ikeja, Lagos", "08147170730", "lagos@fccpc.gov.ng"),
    ("Kaduna", "Kaduna", STATE, "No. 6B Wurno Road, Beside EFCC Zonal Office, Badarawa, Kaduna", "08149787978", "kaduna@fccpc.gov.ng"),
    ("Katsina", "Katsina", STATE, "Umaru Musa Yar'adua Way, Government House Road, Modoji, Katsina", "08163196314", "northwest@fccpc.gov.ng"),
    ("Oyo", "Ibadan", STATE, "No. 69 Ibikunle Avenue, Ekiti Street, Bodija, Ibadan", "09049307940", "oyo@fccpc.gov.ng"),
    ("Osun", "Osogbo", STATE, "Finance Building Complex, Osun State Secretariat, Abere, Osogbo", "08147170733", "southwest@fccpc.gov.ng"),
    ("Plateau", "Jos", STATE, "No. 5 Forest Camp, Bauchi Road, Jos", "", "plateau@fccpc.gov.ng"),
]
CONSUMER_SPELLING = {"abdullahi": "abudullahi", "street": "steeet", "opposite": "opp", "port": "portharcourt", "harcourt": "portharcourt", "bauchi": "bauch"}

# The Lagos violence agency's office, from its contact page.
VIOLENCE_PAGE = "https://lagosdsva.org/contact/"

# NAPTIP's headquarters and nine zonal commands, each from its own page: state, town, name, address,
# page. The pages give only named commanders' mobile numbers, so callers use the national line. It
# has commands in other states whose addresses it does not publish.
NAPTIP = "https://naptip.gov.ng/"
NAPTIP_OFFICES = [
    ("FCT", "Wuse", "Headquarters", "No. 2028 Dalaba Street, Wuse Zone 5, Abuja", "contact/"),
    ("Lagos", "Ikeja", "Lagos command", "165 Oba Ladejobi Street, G.R.A., Ikeja", "lagos-command/"),
    ("Edo", "Benin City", "Benin command", "67 Adesuwa Road, Off Sapele Road, GRA, Benin City", "benin-command/"),
    ("Enugu", "Enugu", "Enugu command", "18B Ekulu West, GRA, Enugu", "enugu-command/"),
    ("Kano", "Kano", "Kano command", "No. 98 Foundation Road, Tarauni, Kano", "kano-command/"),
    ("Borno", "Maiduguri", "Maiduguri command", "No. 15 Zannar Bukar Dipcharima Road, Old GRA, Maiduguri", "maiduguri-command/"),
    ("Benue", "Makurdi", "Makurdi command", "No. 1522 Victor Malu Road Crescent, Kanshio, New GRA, Makurdi", "makurdi-command/"),
    ("Osun", "Osogbo", "Osogbo command", "No. 9 Papa Charlee Street, Ataojo Estate, By NECO, Osogbo", "osogbo-command/"),
    ("Sokoto", "Sokoto", "Sokoto command", "No. 16 Bunza Road, Behind Dogon Daji House, Opposite Husseini Medical Centre, Sokoto", "sokoto-command/"),
    ("Akwa Ibom", "Uyo", "Uyo command", "Plot 40, Akwa Ima Estate, Ikot Akpan Abia, Uyo", "uyo-command/"),
]

# Nigeria's six zones.
ZONES = {
    "North-Central": ["Benue", "Kogi", "Kwara", "Nasarawa", "Niger", "Plateau", "FCT"],
    "North-East": ["Adamawa", "Bauchi", "Borno", "Gombe", "Taraba", "Yobe"],
    "North-West": ["Jigawa", "Kaduna", "Kano", "Katsina", "Kebbi", "Sokoto", "Zamfara"],
    "South-East": ["Abia", "Anambra", "Ebonyi", "Enugu", "Imo"],
    "South-South": ["Akwa Ibom", "Bayelsa", "Cross River", "Delta", "Edo", "Rivers"],
    "South-West": ["Ekiti", "Lagos", "Ogun", "Ondo", "Osun", "Oyo"],
}

# Numbers on the pages that the directory leaves out, because they are directors' own lines and
# not where the public asks for help.
LEFT_OUT = {
    "08063079364", "08035059290", "08036963005", "08083498715", "08053363287", "08023500657", "08063215390",
}

# Our spelling, then the page's: names of places the page misspells, and short forms spelled out.
SPELLING = {
    "osogbo": "oshogbo", "yenagoa": "yenogoa", "abonnema": "abonema", "abakaliki": "abakiliki", "building": "bulding",
    "billiri": "biliri", "ungogo": "unogogo", "beside": "besides", "former": "fmr", "opposite": "opp", "road": "rd",
    "room": "rm", "1st": "st", "university": "universtiy",
}

NHRC_FIXES = {"Universtiy": "University", "secretariat": "Secretariat", "(Opp.SUBEB)": "(Opp. SUBEB)",
              "(Pedrochi - House)": "(Pedrochi House)", "Pepsi, Abeokuta Ogun State": "Pepsi, Abeokuta, Ogun State",
              "Nwaniba Road Uyo": "Nwaniba Road, Uyo", "Mohammed Road Minna": "Mohammed Road, Minna",
              "No. 6 2nd Gate": "No. 6, 2nd Gate", "Phase 1 Birnin-Kebbi": "Phase 1, Birnin Kebbi",
              "Balogun Street Alausa": "Balogun Street, Alausa", "Kano Road Sokoto,": "Kano Road, Sokoto,",
              "Sina Balogun close, Karu site. Abuja": "Sina Balogun Close, Karu Site, Abuja",
              "Way, (Opp. SUBEB)": "Way (Opposite SUBEB)", "Opp. Awaji": "Opposite Awaji", "Street, (Old": "Street (Old"}


def words(text):
    """Give a text's words in lower case, without punctuation.

    :param text: The text.
    :return: The list of words.
    """
    return re.findall(r"[a-z0-9]+", text.lower().replace("’", "").replace("'", ""))


def phones_in(text):
    """Find the phone numbers in a page's text.

    :param text: The page's text.
    :return: The set of 11-digit numbers.
    """
    return set(re.findall(r"0[789][01]\d{8}", re.sub(r"[ \-]", "", text.replace("+234 ", "0").replace("+234", "0"))))


def council_offices(raw):
    """Build the Legal Aid Council's offices and check each against its page.

    :param raw: The folder of saved pages.
    :return: The offices.
    """
    out = []
    for page, rows in OFFICES.items():
        text = (raw / f"{page}.txt").read_text(encoding="utf-8")
        on_page = set(words(text))
        numbers = phones_in(text)
        for state, town, name, address, phone in rows:
            for word in words(address) + words(town):
                if word not in on_page and SPELLING.get(word) not in on_page:
                    raise SystemExit(f"{page}: '{word}' in '{address}' is not on the page")
            if phone and phone not in numbers:
                raise SystemExit(f"{page}: {phone} is not on the page")
            office = {
                "id": "lac-" + re.sub(r"[^a-z0-9]+", "-", f"{state} {town} {name}".lower()).strip("-"),
                "provider": "legal_aid_council", "state": state, "town": town, "name": name, "address": address,
                "phones": [phone] if phone else [], "source": f"{LAC}{page}/",
            }
            if "Nasarawa State" in address:
                office["also_in"] = "Nasarawa"
            out.append(office)
        unused = numbers - {row[4] for row in rows} - LEFT_OUT
        if unused:
            raise SystemExit(f"{page}: numbers on the page but not in the directory: {sorted(unused)}")
    return out


def commission_offices(raw):
    """Read the Human Rights Commission's offices from its page.

    :param raw: The folder of saved pages.
    :return: The offices.
    """
    text = (raw / "nhrc-state-offices.txt").read_text(encoding="utf-8")
    blocks = re.split(r"\n(?=[A-Z][A-Za-z ]+ (?:State|Municipal Office)\n\s*Address:)", "\n" + text)
    out = []
    for block in filter(None, (b.strip() for b in blocks)):
        heading, rest = block.split("\n", 1)
        state = "FCT" if heading.startswith("Abuja") else heading.replace(" State", "").replace("Cross Rivers", "Cross River")
        address = re.search(r"Address:\s*(.*?)\s*(?:Ag\. )?Coordinator:", rest, re.S).group(1)
        address = re.sub(r"\s+", " ", address).strip(" .")
        for old, new in NHRC_FIXES.items():
            address = address.replace(old, new)
        address = re.sub(r"\bNo\.\s*(?=\d)", "No. ", address)
        email = re.search(r"Email:\s*(\S+@nhrc\.gov\.ng)", rest).group(1)
        phones = re.findall(r"0\d{10}", rest)
        if not phones or state not in CAPITALS:
            raise SystemExit(f"Commission office not read: {heading}")
        out.append({
            "id": "nhrc-" + state.lower().replace(" ", "-"), "provider": "human_rights_commission", "state": state,
            "town": "Karu" if state == "FCT" else CAPITALS[state],
            "name": "Abuja Municipal Office" if state == "FCT" else STATE, "address": address,
            "phones": phones, "email": email, "source": NHRC_OFFICES,
        })
    if phones_in(text) != {p for o in out for p in o["phones"]}:
        raise SystemExit("Commission: numbers on the page and in the directory differ")
    out.append({
        "id": "nhrc-headquarters", "provider": "human_rights_commission", "state": "FCT", "town": "Maitama",
        "name": "Headquarters", "address": "No. 19 Aguiyi Ironsi Street, Maitama, Abuja",
        "phones": ["09032192577"], "email": "info@nhrc.gov.ng", "source": NHRC_OFFICES,
    })
    return out


def bureau_offices():
    """Give the Lagos Bureau of the Public Defender's offices, as its FAQ page lists them.

    :return: The offices.
    """
    rows = [
        ("Surulere", "Head office", "2-8 Iyun Road, Off Funsho Williams Avenue, Stadium Hotel Bus Stop, Surulere"),
        ("Ikorodu", "Ikorodu office", "Candide Johnson Court House, Combined High/Magistrate Court, Ita-Elewa, Ikorodu"),
        ("Ogba", "Ogba office", "Samuel Ilori Court House, Ogba, Agege"),
        ("Epe", "Epe office", "Ligali Ayorinde Combined Magistrate/High Court, Epe"),
        ("Badagry", "Badagry office (temporary)", "Main Badagry Town Hall, Badagry"),
    ]
    return [{
        "id": f"bpd-{town.lower()}", "provider": "lagos_public_defender", "state": "Lagos", "town": town, "name": name,
        "address": address, "phones": [], "source": "https://opdlagosstate.org/faq.html",
    } for town, name, address in rows]


def violence_offices():
    """Give the offices of the two agencies that take reports of abuse, read from their pages on 27 December 2026.

    :return: The offices.
    """
    lagos = {
        "id": "dsva-alausa", "provider": "lagos_violence_agency", "state": "Lagos", "town": "Alausa", "name": "Head office",
        "address": "Novel House, Otunba Jobi Fele Way, Central Business District, Alausa, Ikeja", "phones": ["08000333333"],
        "source": VIOLENCE_PAGE,
    }
    return [lagos] + [{
        "id": f"naptip-{state.lower().replace(' ', '-')}", "provider": "naptip", "state": state, "town": town, "name": name,
        "address": address, "phones": [], "source": NAPTIP + page,
    } for state, town, name, address, page in NAPTIP_OFFICES]


def lagos_services():
    """Give the offices of the Lagos services added after they answered a call on 29 December 2026.

    :return: The offices, from their own pages, except the police unit's, whose page gives no address.
    """
    rows = [
        ("justice-alausa", "lagos_justice_ministry", "Alausa", "Ministry of Justice", "Alausa, Ikeja", "https://lagosstatemoj.org/contact/"),
        ("lascopa-ikeja", "lagos_consumer_agency", "Ikeja", "Head office", "2B Soji Adepegba Close, Off Allen Avenue, Ikeja", "https://lascopa.lagosstate.gov.ng/contact-us-2/"),
        ("mirabel-ikeja", "lagos_mirabel_centre", "Ikeja", "Mirabel Centre", "Lagos State University Teaching Hospital (LASUTH), Ikeja", "https://mirabelcentre.org/"),
        ("fida-yaba", "lagos_women_lawyers", "Yaba", "Secretariat", "14/16 Makoko Road, Off Herbert Macaulay Way, Yaba", "https://fida.org.ng/lagos/"),
    ]
    return [{
        "id": f"lagos-{key}", "provider": provider, "state": "Lagos", "town": town, "name": name, "address": address, "phones": [], "source": source,
    } for key, provider, town, name, address, source in rows]


def mediation_offices():
    """Give the Citizens' Mediation Bureau's offices, as its page listed them on 29 December 2026.

    Numbers that did not connect when called that day are left out. The first office answered.

    :return: The offices.
    """
    rows = [
        ("Lagos Island", "16 King George V Road, Onikan, Lagos Island", "08161623237"),
        ("Oshodi", "Oshodi-Isolo Local Government, beside the Marriage Registry, 22 Oyetayo Street, Oshodi", "07083504679"),
        ("Ikorodu", "32 Agbele Road, Igbogbo, Ikorodu", "07086547507"),
        ("Ojo", "Ojo Local Government Council, Ojo", "09021443221"),
        ("Amukoko", "1 Mosafejo Street, opposite the taxi park, Amukoko", "08148850426 07013888405"),
        ("Agege", "Agege Local Government Council, opposite Total Filling Station (Maternity Health Centre), Agege", "08186094280 08053770301"),
        ("Badagry", "Badagry Town Hall, Zoglo Way, by Topo Garage, Badagry", "08124619485"),
        ("Bariga", "10 Akinsola Street, Off Oloja Street, Bariga", "09044848946"),
        ("Iba", "Iba Local Council Development Area, Iba", "08026556503"),
        ("Ibeju-Lekki", "Ibeju-Lekki Local Government, Igando-Oloja, Lagos/Epe Expressway", "08101539034"),
        ("Ikosi-Ejirin", "Primary Health Centre, Agbowa-Ikosi Itokin Road, Ikosi-Ejirin", "08151220930"),
        ("Ojokoro", "Ojokoro Local Council Development Area, Ojokoro", "09063745013"),
        ("Yaba", "201 Herbert Macaulay Road, opposite the police station, Adekunle, Yaba", "07044196250"),
        ("Alausa", "7 LJ Dosunmu Street, opposite Beehive School, Central Business District, Alausa, Ikeja", ""),
        ("Alimosho", "Alimosho Local Government Council, Alimosho", ""),
        ("Epe", "Epe Local Government Secretariat, opposite NEPA, Epe", ""),
        ("Ikotun", "Igando/Ikotun Local Council Development Area, Ikotun", ""),
    ]
    return [{
        "id": f"cmb-{town.lower().replace(' ', '-')}", "provider": "lagos_mediation_bureau", "state": "Lagos", "town": town,
        "name": "Head office" if town == "Alausa" else f"{town} office", "address": address, "phones": phones.split(),
        "source": "https://lagosstatemoj.org/cmc/",
    } for town, address, phones in rows]


def consumer_offices(raw):
    """Build the Consumer Protection Commission's offices and check them against its page.

    :param raw: The folder of saved pages.
    :return: The offices. A zone's office has the zone's name, and serves its states with no office.
    """
    text = (raw / "fccpc-contact.txt").read_text(encoding="utf-8")
    on_page, numbers = set(words(text)), phones_in(text)
    out = []
    for state, town, name, address, phone, email in CONSUMER_OFFICES:
        for word in words(address):
            if word not in on_page and CONSUMER_SPELLING.get(word) not in on_page:
                raise SystemExit(f"fccpc-contact: '{word}' in '{address}' is not on the page")
        if (phone and phone not in numbers) or (email and email not in text):
            raise SystemExit(f"fccpc-contact: {phone} or {email} is not on the page")
        office = {
            "id": "fccpc-" + state.lower(), "provider": "consumer_commission", "state": state, "town": town, "name": name,
            "address": address, "phones": [phone] if phone else [], "source": CONSUMER_PAGE,
        }
        if email:
            office["email"] = email
        if name.endswith("zonal office"):
            office["zone"] = name.replace(" zonal office", "")
        out.append(office)
    out[0]["phones"].append("08056003030")
    if numbers != {p for o in out for p in o["phones"]}:
        raise SystemExit("fccpc-contact: numbers on the page and in the directory differ")
    return out


def places(constitution):
    """List each state's local government areas, from the Constitution's First Schedule.

    :param constitution: The Civic Library's data/constitution.json, parsed.
    :return: The areas by state.
    """
    text = constitution["schedules"][0]["text"]
    states, territory = text.split("PART II", 1)
    states = states[states.index("Capital City") + len("Capital City"):]
    # The table's columns run together in the text. Take the capital out of the lines it landed in.
    for old, new in (("Birnin\nKebbi\nNiger\n", "Niger\n"), ("Akwa\nIbom\n", "Akwa Ibom\n"), ("Cross\nRiver\n", "Cross River\n"),
                     ("PortHarcourt\n", ""), ("Awka West, Awka\n", "Awka West,\n"), ("Anambra West, Awka\n", "Anambra West,\n"),
                     ("Ehime- Owerri\n", "Ehime-\n"), ("Dekina, Lokoja\n", "Dekina,\n"), ("Egbeda, Ibadan\n", "Egbeda,\n"),
                     ("Dutse\nKano\nKatsina\n", "Katsina\n"), ("Akwa Ibom\nYola\n", "Akwa Ibom\n")):
        states = states.replace(old, new)
    names = [s for s in CAPITALS if s != "FCT"]
    starts = []
    at = 0
    for state in names:
        found = re.compile(rf"^{state}(?=\s)", re.M).search(states, at)
        # A capital with its state's name, such as Gombe, can come before the state's own line.
        while re.match(rf"{state}\s*\n{state}\b", states[found.start():]):
            found = re.compile(rf"^{state}(?=\s)", re.M).search(states, found.end())
        starts.append(found.start())
        at = found.end() + 40
    out = {}
    for i, state in enumerate(names):
        block = states[starts[i] + len(state):starts[i + 1] if i + 1 < len(names) else None]
        lines = [line.strip() for line in block.strip().split("\n")]
        capital = {CAPITALS[state], CAPITALS[state].replace("Yenagoa", "Yenegoa")}
        # A line that is only the capital's name is the table's third column, unless the list
        # is still waiting for its last item.
        kept = []
        for n, line in enumerate(lines):
            waiting = kept and re.search(r"[,/]$", kept[-1]) and n == len(lines) - 1
            if line in capital and not waiting:
                continue
            kept.append(line)
        joined = re.sub(r"([-/])\s+", r"\1", " ".join(kept))
        out[state] = [x.strip(" .") for x in joined.split(",") if x.strip(" .")]
    council_text = territory[territory.index("Headquarters") + len("Headquarters"):]
    council_lines = [line.strip() for line in council_text.strip().split("\n") if line.strip()]
    out["FCT"] = council_lines[0:12:2]
    # Nigeria has 774 areas. The printed Schedule gives Yobe one more, "Karawa" after "Karasuwa".
    count = sum(len(a) for a in out.values())
    if count != 775:
        raise SystemExit(f"Read {count} local areas from the First Schedule, not 775")
    return out


def main(raw, target, constitution):
    """Build, check and write the directory.

    :param raw: The folder of saved pages.
    :param target: The JSON file to write.
    :param constitution: The Civic Library's constitution.json.
    """
    raw = Path(raw)
    base = json.loads(Path(target).with_name("providers.json").read_text(encoding="utf-8"))
    call_centre = phones_in((raw / "contact-us.txt").read_text(encoding="utf-8"))
    listed = {p for line in base["providers"][0]["lines"] for p in line["phones"]}
    if call_centre != listed:
        raise SystemExit(f"Council call centre: page has {sorted(call_centre)}, providers.json has {sorted(listed)}")
    offices = council_offices(raw) + commission_offices(raw) + bureau_offices() + consumer_offices(raw) + violence_offices() + lagos_services() + mediation_offices()
    for state in CAPITALS:
        for provider in ("legal_aid_council", "human_rights_commission"):
            if not any(o["state"] == state and o["provider"] == provider for o in offices):
                raise SystemExit(f"{state} has no {provider} office")
    if len({o["id"] for o in offices}) != len(offices):
        raise SystemExit("Two offices have the same id")
    zones = {state: zone for zone, states in ZONES.items() for state in states}
    if set(zones) != set(CAPITALS):
        raise SystemExit("A state has no zone")
    areas = places(json.loads(Path(constitution).read_text(encoding="utf-8")))
    data = {"checked_on": CHECKED_ON, "states": [{"name": s, "capital": c, "zone": zones[s], "areas": areas[s]} for s, c in CAPITALS.items()],
            "offices": offices}
    Path(target).write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"OK: {len(offices)} offices in 36 states and the FCT, "
          f"{sum(len(a) for a in areas.values())} local areas, {sum(not o['phones'] for o in offices)} offices without a number")


if __name__ == "__main__":
    main(*sys.argv[1:])
