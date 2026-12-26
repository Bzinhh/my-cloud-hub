// Nhận diện máy đang dùng: "pc" hoặc "phone" (đổi được trong mục Giao diện)
window.Device = {
  get() {
    try { const v = localStorage.getItem("mch-device"); if (v === "pc" || v === "phone") return v; } catch (e) {}
    const mobile = navigator.userAgentData?.mobile || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
      || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    return mobile ? "phone" : "pc";
  },
  set(v) { try { v ? localStorage.setItem("mch-device", v) : localStorage.removeItem("mch-device"); } catch (e) {} },
  label: d => d === "pc" ? "PC" : d === "phone" ? "Điện thoại" : "Thêm từ Drive"
};
