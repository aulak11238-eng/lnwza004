import requests
import json
import re


def redeem_voucher(url: str, phone: str):
    match = re.search(r"v=([\w\d]+)", url)
    if not match:
        return None, "⚠️ ลิงก์ซองไม่ถูกต้อง"

    voucher_code = match.group(1)

    headers = {
        "Accept": "application/json",
        "Content-Type": "application/json",
        "User-Agent": (
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) "
            "AppleWebKit/605.1.15 (KHTML, like Gecko) "
            "Version/17.0 Mobile/15E148 Safari/604.1"
        ),
        "Referer": f"https://gift.truemoney.com/campaign/?v={voucher_code}",
    }

    try:
        verify_url = (
            f"https://gift.truemoney.com/campaign/vouchers/"
            f"{voucher_code}/verify?mobile={phone}"
        )
        res_verify = requests.get(verify_url, headers=headers, timeout=10)

        if res_verify.status_code != 200:
            return None, "⚠️ ไม่สามารถติดต่อเซิร์ฟเวอร์ได้"

        v_data = res_verify.json()

        status_msg = v_data.get("status", {}).get("message")
        if status_msg != "success":
            return None, f"❌ ข้อผิดพลาด: {status_msg}"

        owner_name = v_data["data"]["owner_profile"]["full_name"]
        amount = v_data["data"]["voucher"]["amount_baht"]
        available = int(v_data["data"]["voucher"]["available"])

        if available == 0:
            return None, f"Empty! ซองจากคุณ {owner_name} ถูกรับไปหมดแล้ว"

        redeem_url = (
            f"https://gift.truemoney.com/campaign/vouchers/{voucher_code}/redeem"
        )
        payload = {"mobile": phone, "voucher_hash": voucher_code}

        res_redeem = requests.post(
            redeem_url, headers=headers, data=json.dumps(payload), timeout=10
        )
        result = res_redeem.json()

        if (
            res_redeem.status_code == 200
            and result.get("status", {}).get("message") == "success"
        ):
            return {"owner": owner_name, "amount": amount}, "success"

        return None, result.get("status", {}).get("message", "โอนเงินไม่สำเร็จ")

    except requests.exceptions.RequestException as e:
        return None, f"⚠️ เครือข่ายผิดพลาด: {str(e)}"
    except (KeyError, ValueError) as e:
        return None, f"⚠️ รูปแบบข้อมูลตอบกลับผิดพลาด: {str(e)}"
    except Exception as e:
        return None, f"Error: {str(e)}"


def main():
    MY_PHONE = "0987654321"

    print("-" * 30)
    print("🧧 TRUE MONEY GIFT AUTO-REDEEM")
    print(f"📱 เบอร์รับเงิน: {MY_PHONE}")
    print("-" * 30)

    while True:
        voucher_url = input(
            "\n🔗 วางลิงก์ซองที่นี่ (หรือพิมพ์ exit เพื่อออก): "
        ).strip()

        if voucher_url.lower() == "exit":
            break

        if not voucher_url:
            continue

        print("[*] กำลังดำเนินการ...")
        data, status = redeem_voucher(voucher_url, MY_PHONE)

        if status == "success":
            print("✅ รับเงินสำเร็จ!")
            print(f"👤 จากคุณ: {data['owner']}")
            print(f"💰 จำนวนเงิน: {data['amount']} บาท")
        else:
            print(f"{status}")

        print("-" * 20)


if __name__ == "__main__":
    main()
    