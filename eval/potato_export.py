"""Export the tuber classifier for the browser: photo 448x448 RGB 0..255 in, four probabilities out.
Preprocessing and averaging over four 90-degree turns live inside the file.

Usage: python eval/potato_export.py <weights.pt> <out.onnx>
"""
import sys
import numpy as np, onnxruntime as ort, torch, torch.nn as nn
from torchvision.models import mobilenet_v3_large


class Tuber(nn.Module):
    def __init__(self):
        super().__init__(); self.n = mobilenet_v3_large(); self.n.classifier[3] = nn.Linear(1280, 4)
        self.n.load_state_dict(torch.load(sys.argv[1], map_location='cpu'))
        self.register_buffer('m', torch.tensor([.485, .456, .406]).view(1, 3, 1, 1)); self.register_buffer('d', torch.tensor([.229, .224, .225]).view(1, 3, 1, 1))

    def forward(self, x):
        a = (x.permute(0, 3, 1, 2) / 255 - self.m) / self.d
        b = a.transpose(2, 3)
        return self.n(torch.cat([a, b.flip(2), a.flip((2, 3)), b.flip(3)])).sigmoid().mean(0, keepdim=True)


net = Tuber().eval(); x = torch.rand(1, 448, 448, 3) * 255
torch.onnx.export(net, (x,), sys.argv[2], input_names=['photo'], output_names=['p'], dynamo=True, external_data=False, optimize=True)
print('расхождение с PyTorch', np.abs(ort.InferenceSession(sys.argv[2]).run(None, {'photo': x.numpy()})[0] - net(x).detach().numpy()).max())
