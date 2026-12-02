"use client";

import { useEffect } from "react";
import { Button } from "@/components/Buttons";

// Хуудас ачаалагдмагц хэвлэх цонхыг нээнэ (зураг, QR ачаалагдахыг хүлээнэ). Дэлгэцэн дээр л харагдана.
// hint: хэвлэх цонхонд PDF болгон хадгалах заавар г.м. (заавал биш)
const PrintToolbar = ({ label = "Хэвлэх", hint = null }) => {
  useEffect(() => {
    const timer = setTimeout(() => window.print(), 600);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="space-y-2 py-4 print:hidden">
      <div className="flex justify-center gap-2">
        <Button variant="primary" onClick={() => window.print()}>
          {label}
        </Button>
        <Button onClick={() => window.close()}>Хаах</Button>
      </div>
      {hint && <p className="text-center text-sm text-gray-500">{hint}</p>}
    </div>
  );
};

export default PrintToolbar;
